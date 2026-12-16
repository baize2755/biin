import {validDate} from '../lib/project-lifecycle.mjs';

const headings = ['MON','TUE','WED','THU','FRI','SAT','SUN'];
const html = value => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, key) =>
  ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[key]);

function rowsFromBoxes(xml) {
  const words = [];
  for (const word of xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
    const [left, top, right, bottom] = word.slice(1,5).map(Number);
    words.push({left,right,x:(left+right)/2,y:(top+bottom)/2,h:bottom-top,text:html(word[5])});
  }
  words.sort((a,b) => a.y-b.y || a.left-b.left);
  const rows = [];
  for (const word of words) {
    const row = rows.at(-1);
    if (row && word.y-row.y < Math.max(3, word.h*0.38)) row.words.push(word);
    else rows.push({y:word.y,words:[word]});
  }
  for (const row of rows) row.words.sort((a,b) => a.left-b.left);
  return rows;
}

function dayParts(text) {
  const match = String(text ?? '').trim().match(/^(?:(20\d{2})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?$/);
  if (!match) return null;
  const [,year,month,day] = match;
  const md = month.padStart(2,'0') + '-' + day.padStart(2,'0');
  if (!validDate((year || '2000') + '-' + md)) return null;
  return {year:year ? Number(year) : null,md};
}

export function scheduleDate(value, year = null) {
  const date = dayParts(value);
  const y = date?.year || year;
  return date && y && validDate(y + '-' + date.md) ? y + '-' + date.md : '';
}

function following(a,b) {
  const reference = new Date('2000-' + a + 'T00:00:00Z');
  reference.setUTCDate(reference.getUTCDate()+1);
  return reference.toISOString().slice(5,10) === b || (a==='02-28' && b==='03-01');
}

export function productionPhase(title) {
  if (/shoot(?:ing)?\s*(?:day|\d)|开拍|开机|杀青|^拍摄(?:日|第|$)/i.test(title)) return 'shoot';
  if (/正式投放|交付|交片|final\s*master|上线|\bdeliver(?:y)?\b/i.test(title)) return 'delivery';
  if (/ppm|筹备|场地|服装|演员|美术|勘景|选角/i.test(title)) return 'preproduction';
  if (/脚本|创意|文案|项目确认/i.test(title)) return 'creative';
  if (/调色|online|混音|包装|合成|送审/i.test(title)) return 'finish';
  if (/offline|copy|剪辑|定剪|revision|修改/i.test(title)) return 'edit';
  return 'custom';
}

function joinWords(words) {
  return words.map(word=>word.text).join(' ')
    .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1')
    .replace(/O\s*ffl\s*ine|O\s+ine/gi,'Offline')
    .replace(/Con\s+fi\s*rmed|Con\s+rmed/gi,'Confirmed')
    .replace(/\s*([/])\s*/g,'$1').trim();
}

export function calendarTasks(xml, {scheduleYear = null, creationDate = ''} = {}) {
  const pages = [...xml.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g)];
  const collected = [];
  let priorDate = '', rollingYear = null, basis = '', unknownYear = false;
  for (const [index,page] of pages.entries()) {
    const rows = rowsFromBoxes(page[1]);
    const bands = rows.map((row,i) => {
      const dates = row.words.map(word => ({...word,date:dayParts(word.text)})).filter(word => word.date);
      if (dates.length !== 7 || !dates.slice(1).every((word,k) => following(dates[k].date.md,word.date.md))) return null;
      const dx = (dates[6].x - dates[0].x)/6;
      if (dx < 20 || dates.slice(1).some((d,k) => Math.abs(d.x-dates[k].x-dx)>dx*0.19)) return null;
      return {i,dates,dx};
    }).filter(Boolean);
    if (!bands.length) continue;
    const weekdayRow = rows.slice(0,bands[0].i).some(row =>
      row.words.map(word=>word.text.toUpperCase()).join(' ').includes(headings.join(' ')));
    if (!rollingYear) {
      const explicit = bands[0].dates[0].date.year;
      const createdYear = Number(creationDate.slice(0,4));
      const firstDay = bands[0].dates[0].date.md;
      const nearCreation = validDate(creationDate) && Math.abs(Date.parse(createdYear+'-'+firstDay)-Date.parse(creationDate))<=183*86400000;
      const createdDay = scheduleDate(firstDay,createdYear);
      if (explicit) {
        rollingYear=explicit;basis='原件年份';
      } else if (scheduleYear) {
        rollingYear=scheduleYear;basis='导入时选择的年份';
      } else if (weekdayRow && nearCreation && createdDay && new Date(createdDay+'T00:00:00Z').getUTCDay()===1) {
        rollingYear=createdYear;basis='PDF 创建年份与原件星期一致';
      }
    }
    for (const [bandIndex,band] of bands.entries()) {
      const from = band.i+1, until = bands[bandIndex+1]?.i ?? rows.length;
      const days = band.dates.map(word => {
        const {md,year}=word.date;
        if (year) rollingYear=year;
        else if (rollingYear && priorDate && priorDate>md && priorDate.startsWith('12-') && md.startsWith('01-')) rollingYear++;
        priorDate=md;
        return scheduleDate(md,rollingYear);
      });
      if (weekdayRow && days[0] && new Date(days[0]+'T00:00:00Z').getUTCDay()!==1) {
        if (scheduleYear) throw Object.assign(Error('所选排期年份与原件的星期不一致，请核对年份后重新提交。'),{status:400});
        days.fill('');
      }
      for (const row of rows.slice(from,until)) {
        if (/^(?:note\s*[:：]|备注\s*[:：]|说明\s*[:：])/i.test(joinWords(row.words))) break;
        const cells = band.dates.map(() => []);
        for (const word of row.words) {
          const column=Math.round((word.x-band.dates[0].x)/band.dx);
          if (cells[column]) cells[column].push(word);
        }
        cells.forEach((cell,column) => {
          const title = joinWords(cell).replace(/^项确认$/, '项目确认')
            .replace(/(美术|服装)案/g, '$1方案').replace(/^调(?=[单案])/, '调色').replace(/^调色案/, '调色方案');
          if (!title || !/[\p{L}]/u.test(title) || dayParts(title)) return;
          const date = days[column];
          if (!date) unknownYear = true;
          const source = 'PDF 第'+(index+1)+'页 · '+band.dates[column].text+' · '+headings[column];
          collected.push({id:'p'+(index+1)+'r'+band.i+'y'+row.y.toFixed(1)+'c'+column,
            title,phase:productionPhase(title),startDate:date,endDate:date,source});
        });
      }
    }
  }
  if (collected.length<4 || collected.length>300) return null;
  return {tasks:collected,basis:unknownYear?'原件有月日，年份待核对':basis,
    warnings:unknownYear?['原件日期只有月日，年份待核对。请在导入时选择正确年份后重新提交。']:[]};
}

export function datedTextRows(text) {
  const tasks=[];
  const pattern=/\b20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g;
  for (const [i,line] of text.split('\n').entries()) {
    const matches=[...line.matchAll(pattern)];
    if (!matches.length || matches.length>2) continue;
    const title=line.replace(pattern,' ').replace(/[\s—–~～至-]+$/,'').replace(/^[\s—–~～至-]+/,'').trim();
    const startDate=scheduleDate(matches[0][0]);
    const endDate=matches.length===2?scheduleDate(matches[1][0]):startDate;
    if (!startDate || !endDate || endDate<startDate || !/[\p{L}]/u.test(title) || title.length>160) continue;
    tasks.push({id:'line-'+(i+1),title,phase:productionPhase(title),startDate,endDate,source:'原件第'+(i+1)+'行 '+line.trim().slice(0,180)});
  }
  return tasks.length>=2?tasks:[];
}
