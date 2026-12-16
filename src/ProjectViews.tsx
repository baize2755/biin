import React, {useState} from 'react';
import {ChevronDown, ChevronLeft, ChevronRight, ChevronUp} from 'lucide-react';
import {money} from '../lib/ledger.mjs';
import {
  DisplayRecord, WEEKDAYS, calendarWeeks, chinaToday, datedTasks, displayedExpenseCents,
  expenseSpec, initialScheduleMonth, isKeyMilestone, monthLabel, monthSelection, quoteGroups,
  scheduleDayLabel, scheduleRange, scheduleStart, scheduleTone, shiftMonth, tasksOnDay
} from './ProjectDisplay';

const phases: Record<string, string> = {
  creative:'创意脚本', preproduction:'前期筹备', shoot:'拍摄', edit:'剪辑',
  finish:'后期制作', delivery:'交付', custom:'自定义'
};
const colors = [['preparation','筹备'], ['shoot','拍摄'], ['post','后期'], ['delivery','交付']];

function ScheduleTask({task, onTask}: {task: DisplayRecord; onTask?: (task: DisplayRecord) => void}) {
  const title = String(task.title || '');
  const secondary = [scheduleRange(task), task.location].filter(Boolean).join(' · ');
  const stage = [phases[String(task.phase)] || '制片节点', isKeyMilestone(task) && '重点', task.done === true && '已完成']
    .filter(Boolean).join(' · ');
  const className = 'lc-schedule-task lc-tone-' + scheduleTone(task);
  const content = <><i aria-hidden="true"/><span><b>{title}</b><small>{secondary}</small><em>{stage}</em></span>{onTask && <ChevronRight size={18}/>}</>;
  return onTask
    ? <button className={className} onClick={() => onTask(task)}>{content}</button>
    : <div className={className}>{content}</div>;
}

export function ProjectSchedule({tasks, onTask}: {tasks: DisplayRecord[]; onTask?: (task: DisplayRecord) => void}) {
  const [requestedMonth,setMonth] = useState('');
  const [requestedDay,setDay] = useState('');
  const [list,setList] = useState(false);
  const [limit,setLimit] = useState(40);
  const month = requestedMonth || initialScheduleMonth(tasks);
  const day = requestedDay || monthSelection(tasks, month);
  const active = tasksOnDay(tasks, day);
  const ordered = datedTasks(tasks);
  const undated = tasks.filter(task => task.archived !== true && !scheduleStart(task));
  function move(offset: number) {
    const next = shiftMonth(month, offset);
    setMonth(next);
    setDay(monthSelection(tasks, next));
  }
  if (!tasks.length) return <p className="lc-muted">暂无制片节点</p>;
  return <div className="lc-schedule">
    <div className="lc-calendar-toolbar">
      {!list && <div className="lc-month-controls">
        <button type="button" aria-label="上个月" onClick={() => move(-1)}><ChevronLeft size={19}/></button>
        <strong aria-live="polite">{monthLabel(month)}</strong>
        <button type="button" aria-label="下个月" onClick={() => move(1)}><ChevronRight size={19}/></button>
      </div>}
      <button type="button" className="lc-view-toggle" onClick={() => {setList(!list);setLimit(40);}}>{list ? '月历' : '列表'}</button>
    </div>
    {!list && <>
      <div className="lc-calendar-grid" aria-label={monthLabel(month) + '制片日历'}>
        {WEEKDAYS.map(weekday => <span className="lc-weekday" key={weekday}>周{weekday}</span>)}
        {calendarWeeks(tasks, month).flatMap(week => week.days.map(cell =>
          <button key={cell.date} type="button" disabled={!cell.inMonth}
            aria-label={scheduleDayLabel(cell.date,true) + '，' + cell.tasks.length + ' 个节点'}
            aria-current={cell.date === chinaToday() ? 'date' : undefined} aria-pressed={cell.date === day}
            onClick={() => {setMonth(month);setDay(cell.date);}}>
            <span>{cell.number}</span>
            <span className="lc-calendar-dots" aria-hidden="true">
              {cell.tasks.slice(0,3).map(task => <i className={'lc-tone-' + scheduleTone(task)} key={String(task.id)}/>)}
              {cell.tasks.length > 3 && <small>+{cell.tasks.length-3}</small>}
            </span>
          </button>))}
      </div>
      <div className="lc-calendar-legend">
        {colors.map(([color,name]) => <span key={color}><i className={'lc-tone-' + color}/>{name}</span>)}
      </div>
      <h3 className="lc-day-heading">{scheduleDayLabel(day)} · {active.length} 个节点</h3>
      {!active.length && <p className="lc-muted">当天没有排期</p>}
      {active.map(task => <ScheduleTask task={task} onTask={onTask} key={String(task.id)}/>)}
    </>}
    {list && <>
      {ordered.slice(0,limit).map(task => <ScheduleTask task={task} onTask={onTask} key={String(task.id)}/>)}
      {ordered.length > limit && <button className="text-button" onClick={() => setLimit(limit+40)}>加载更多节点</button>}
    </>}
    {!!undated.length && <>
      <h3 className="lc-day-heading">日期待定</h3>
      {undated.map(task => <ScheduleTask task={task} onTask={onTask} key={String(task.id)}/>)}
    </>}
  </div>;
}

export function QuoteBreakdown({rows,onItem}: {rows: DisplayRecord[]; onItem?: (row: DisplayRecord) => void}) {
  const [query,setQuery] = useState('');
  const [opened,setOpened] = useState('');
  const [limit,setLimit] = useState(30);
  const groups = quoteGroups(rows, query);
  if (!rows.length) return <p className="lc-muted">暂无费用明细</p>;
  return <div className="lc-quote-breakdown">
    <div className="lc-quote-head">
      <h3>费用明细 · {rows.length} 项</h3>
      <input type="search" aria-label="搜索费用明细" placeholder="搜索分类、费用或备注" value={query}
        onChange={e => {setQuery(e.target.value);setLimit(30);}}/>
    </div>
    {!groups.length && <p className="lc-muted">没有匹配的费用</p>}
    {groups.map(group => {
      const open = opened === group.key;
      return <section key={group.key} className="lc-quote-group">
        <button className="lc-quote-group-toggle" type="button" aria-expanded={open}
          onClick={() => {setOpened(open ? '' : group.key);setLimit(30);}}>
          <span><b>{group.title}</b><small>{[group.sheet, group.items.length+' 项',
            group.unknown ? group.unknown+' 项金额待核对' : ''].filter(Boolean).join(' · ')}</small></span>
          <strong>{group.unknown === group.items.length ? '待核对' : '¥ '+money(group.amountCents)}</strong>
          {open ? <ChevronUp size={17}/> : <ChevronDown size={17}/>}
        </button>
        {open && <div className="lc-quote-items">
          {group.matches.slice(0,limit).map(row => {
            const amount = displayedExpenseCents(row);
            return <div className="lc-quote-item" key={String(row.id)}>
              <div><b>{String(row.name)}</b><strong>{amount === null ? '待核对' : '¥ '+money(amount)}</strong></div>
              {expenseSpec(row) && <small>{expenseSpec(row)}</small>}
              {!!row.note && <p>{String(row.note)}</p>}
              {!!row.source && <small>{String(row.source)}</small>}
              {onItem && <button className="text-button" aria-label={'核对 '+row.name} onClick={() => onItem(row)}>核对明细</button>}
            </div>;
          })}
          {group.matches.length > limit && <button className="text-button" onClick={() => setLimit(limit+30)}>加载更多明细</button>}
        </div>}
      </section>;
    })}
  </div>;
}
