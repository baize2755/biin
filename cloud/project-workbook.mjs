import path from 'node:path';
import {unzipBytes} from '../desktop/docx.mjs';
import {MAX_EXPENSE_ITEMS} from '../lib/project-lifecycle.mjs';

function xmlText(source = '') {
  return source.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (match, value) => {
    if (value[0] !== '#') return {lt:'<', gt:'>', quot:'"', apos:"'", amp:'&'}[value.toLowerCase()];
    const number = value[1].toLowerCase() === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1));
    return number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : match;
  });
}

const attributes = source => Object.fromEntries([...source.matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const textRuns = source => [...source.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => xmlText(m[1])).join('');

export function readWorkbook(bytes) {
  const parts = unzipBytes(bytes);
  if ([...parts.keys()].some(name => /vbaProject|activeX|embeddings\/|externalLinks\//i.test(name))) {
    throw Error('请使用不含宏、外部工作簿链接或嵌入对象的XLSX');
  }
  const xml = name => parts.get(name)?.toString('utf8') || '';
  const strings = [...xml('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match => textRuns(match[1]));
  const relations = new Map([...xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]+)>/g)]
    .map(match => { const a = attributes(match[1]); return [a.Id, a.Target]; }));
  const sheets = [];
  let cellCount = 0;
  for (const entry of xml('xl/workbook.xml').matchAll(/<sheet\b([^>]+)>/g)) {
    const sheet = attributes(entry[1]);
    const target = relations.get(sheet['r:id']);
    if (!target || sheet.state === 'hidden' || sheet.state === 'veryHidden') continue;
    const filename = target.startsWith('/') ? target.slice(1) : path.posix.normalize('xl/' + target);
    if (!filename.startsWith('xl/worksheets/') || !parts.has(filename)) throw Error('工作表路径无效');
    const rows = [];
    for (const row of xml(filename).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = [];
      for (const cell of (row[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (++cellCount > 200000) throw Error('工作簿单元格过多，请按工作表拆分');
        const a = attributes(cell[1]);
        const body = cell[2] || '';
        const raw = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
        const formula = body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
        const value = a.t === 's' ? strings[Number(raw)] || '' : a.t === 'inlineStr' ? textRuns(body) : xmlText(raw);
        if (value.trim() || formula !== undefined) {
          cells.push({ref:a.r, column:a.r?.match(/^[A-Z]+/)?.[0], value, formula, missingCache:formula !== undefined && !raw?.trim()});
        }
      }
      if (cells.length) rows.push({number:Number(attributes(row[1]).r) || rows.length + 1, cells});
    }
    const sourceName = xmlText(sheet.name);
    sheets.push({name:sourceName.trim(), sourceName, index:sheets.length, rows});
  }
  if (!sheets.some(sheet => sheet.rows.length)) throw Error('没有可读取的工作表内容');
  return sheets;
}

function rowText(row, formulas = true) {
  return '第' + row.number + '行 ' + row.cells.map(cell => {
    const suffix = cell.formula !== undefined
      ? ' [公式：' + (formulas ? xmlText(cell.formula).slice(0, 300) : '') + (cell.missingCache ? '；缓存缺失' : '；缓存值已列') + ']'
      : '';
    return cell.ref + '=' + cell.value.slice(0, 1200) + suffix;
  }).join(' | ');
}

export function workbookText(bytes) {
  return readWorkbook(bytes).map(sheet => ['工作表：' + sheet.sourceName, ...sheet.rows.map(row => rowText(row))].join('\n')).join('\n');
}

const columnNames = {
  name: /^(?:item(?:\s*name)?\s*(?:[/／]|$)|费用项目|项目(?:名称)?$|明细(?:名称)?$|费用名称|名称$|品名|description$)/i,
  unit: /^(?:unit\s*(?:[/／]|$)|单位$)/i,
  quantity: /^(?:pax|qty|quantity|人数|数量|人次)/i,
  days: /^(?:days?|天数|拍摄天数)(?:\s*[/／]|$)/i,
  unitPrice: /^(?:cost\s*[/／]\s*单价|unit\s*price|单价|费率)/i,
  amount: /^(?:budget|amount|金额|预算|费用金额|合价|小计|total\s*price)/i,
  category: /^(?:category|费用分类|类别|分类|类目)(?:\s*[/／]|$)/i,
  note: /^(?:note|remarks|备注|说明)/i
};

function detailHeader(row) {
  const columns = {};
  for (const cell of row.cells) {
    const label = cell.value.trim();
    for (const [key, pattern] of Object.entries(columnNames)) {
      if (pattern.test(label)) columns[key] = cell.column;
    }
  }
  return columns.name && columns.amount && ['unit','quantity','days','unitPrice','category'].some(key => columns[key]) ? columns : null;
}

function numberValue(cell, money = false) {
  const value = cell?.value.trim().replace(/^[¥￥]\s*/, '').replace(/[,，]/g, '');
  if (cell?.missingCache || !value || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number > 1e10) return null;
  return money ? number.toFixed(2) : number;
}

const headingPattern = /^([A-Z])\s*[.．、/／)]+\s*(\D.*)/;
const sectionTotal = /^\s*(?:total\s+[A-Z]\b|[A-Z]\s*(?:类|项)?小计|分类小计)/i;
const overallTotal = /(?:合计|总计|小计|未税金额|含税金额|税额|税费|发票税|优惠价|优惠后|折扣后|grand total|accumulative total|subtotal|sale tax|package|total amount|^total\s*$)/i;

function inspectSheet(sheet) {
  const items = [];
  const context = [];
  const totals = [];
  let columns;
  let category = '未分类';
  let categoryCode = '';
  let unclearIndexedRows = 0;
  let missingFormulaAmounts = 0;
  for (const row of sheet.rows) {
    const first = row.cells[0].value.trim();
    const heading = first.match(headingPattern);
    if (heading && row.cells.length === 1) {
      categoryCode = heading[1];
      category = heading[2].trim();
      context.push(row);
      continue;
    }
    const nextHeader = detailHeader(row);
    if (nextHeader) {
      columns = nextHeader;
      context.push(row);
      continue;
    }
    const isSectionTotal = row.cells.some(cell => sectionTotal.test(cell.value.trim()));
    if (!isSectionTotal && overallTotal.test(first) && row.cells.length >= 2 && first.length <= 80) {
      const numbers = row.cells.slice(1).filter(cell => numberValue(cell, true) !== null);
      const amountCell = numbers.find(cell => cell.column === columns?.amount) || numbers.at(-1);
      if (amountCell) {
        const taxIncluded = /未税|不含税|accumulative total|subtotal/i.test(first) ? false
          : /含税|grand total/i.test(first) ? true : null;
        totals.push({id:'s' + sheet.index + 'r' + row.number, label:first, amount:numberValue(amountCell, true),
          taxIncluded, source:sheet.name + '!' + amountCell.ref});
      }
    }
    const isTotal = isSectionTotal || totals.at(-1)?.id === 's' + sheet.index + 'r' + row.number;
    if (isTotal) {
      context.push(row);
      if (!isSectionTotal) columns = undefined;
      continue;
    }
    const cellAt = key => row.cells.find(cell => cell.column === columns?.[key]);
    const name = cellAt('name')?.value.trim();
    const hasDetail = columns && ['unit','quantity','days','unitPrice','amount','note'].some(key => cellAt(key));
    if (name && hasDetail) {
      const amountCell = cellAt('amount');
      if (amountCell?.missingCache) missingFormulaAmounts++;
      items.push({
        id: 's' + sheet.index + 'r' + row.number, sheet: sheet.name,
        category: cellAt('category')?.value.trim() || category,
        categoryCode: cellAt('category')?.value.trim() ? '' : categoryCode, name, unit: cellAt('unit')?.value || '',
        quantity: numberValue(cellAt('quantity')), days: numberValue(cellAt('days')),
        unitPrice: numberValue(cellAt('unitPrice'), true), amount: numberValue(amountCell, true),
        source: sheet.name + '!' + cellAt('name').ref + (amountCell ? ':' + amountCell.ref : ''),
        note: cellAt('note')?.value || ''
      });
    } else {
      if (/^\d+\s*[、.)．]?$/.test(first) && row.cells.length > 2) unclearIndexedRows++;
      context.push(row);
    }
  }
  return {sheet, items, context, totals, unclearIndexedRows, missingFormulaAmounts};
}

function batchesFor(sheet, rows, mode) {
  const batches = [];
  let current = [];
  let size = 0;
  const maxRows = mode === 'quote-summary' ? 90 : 32;
  function flush() {
    if (!current.length) return;
    batches.push({
      mode, sheet:sheet.name, label:sheet.name + ' · ' + current[0].number + '–' + current.at(-1).number + '行',
      text: '工作表：' + sheet.name + '\n' + current.map(row => rowText(row, mode !== 'quote-summary')).join('\n'),
      images: []
    });
    current = [];
    size = 0;
  }
  for (const row of rows) {
    const length = rowText(row, mode !== 'quote-summary').length;
    if (current.length >= maxRows || size + length > 12500) flush();
    current.push(row);
    size += length;
  }
  flush();
  return batches;
}

export function prepareWorkbookQuote(bytes) {
  const summaries = readWorkbook(bytes).map(inspectSheet);
  const structured = summaries.some(part => part.items.length && !part.unclearIndexedRows);
  const result = {parts:[], workbook:{items:[], totals:[], warnings:[]}, images:[], text:''};
  for (const part of summaries) {
    const {sheet} = part;
    const isCover = /(?:cover|总览|总表|汇总|summary)/i.test(sheet.name);
    if (part.items.length && !part.unclearIndexedRows) {
      result.workbook.items.push(...part.items);
      if (part.missingFormulaAmounts) {
        result.workbook.warnings.push(sheet.name + '有' + part.missingFormulaAmounts + '条金额缺少公式缓存，请核对原表。');
      }
      result.parts.push(...batchesFor(sheet, part.context, 'quote-summary'));
    } else if (isCover && structured) {
      result.parts.push(...batchesFor(sheet, sheet.rows, 'quote-summary'));
    } else {
      result.parts.push(...batchesFor(sheet, sheet.rows, 'quote-lines'));
    }
    result.workbook.totals.push(...part.totals);
  }
  // Small adjacent summary batches can share one model call, with sheet names intact.
  const merged = [];
  for (const part of result.parts) {
    const prior = merged.at(-1);
    if (part.mode === 'quote-summary' && prior?.mode === part.mode && prior.text.length + part.text.length < 12500) {
      prior.text += '\n\n' + part.text;
      prior.label += ' / ' + part.label;
    } else {
      merged.push(part);
    }
  }
  result.parts = merged;
  if (result.workbook.items.length > MAX_EXPENSE_ITEMS) throw Error('单份资料支持最多' + MAX_EXPENSE_ITEMS + '条费用明细');
  if (result.parts.length > 160) throw Error('待识别内容过多，请按工作表分成几份资料');
  return result;
}
