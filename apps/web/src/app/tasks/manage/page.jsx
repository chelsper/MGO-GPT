"use client";

import { useEffect, useRef, useState } from "react";
import { briefingDate } from "@/utils/outreachBriefing";
import { requestProjectOutreach } from "@/utils/projectOutreachRequest";
import { assignmentBody, teamCounts, teamRows, teamViews } from "@/utils/outreachManagement";
import { POOL_CALLS } from "@/utils/poolCalls";
import styles from "./team.module.css";

const endpoint = "/api/project-outreach/manager";
const projectLink = key => "/project-outreach/" + encodeURIComponent(key) + "?view=manage";
const date = day => day ? briefingDate(day) : "";
const pageSize = 25;

function AssignCalls({ list, rows, today, busy, cancel, save }) {
  const [caller,setCaller] = useState("");
  const [due,setDue] = useState(list.deadline >= today ? list.deadline : "");
  const [confirm,setConfirm] = useState(false);
  const selected = list.callers.find(person => person.id === Number(caller));
  const body = assignmentBody(list,rows,Number(caller),due);
  return <section className={styles.assignment} aria-label="Assign project calls">
    <div>
      <strong>{rows.length} selected / {list.title}</strong>
      <p>Call assignments only. No change to NXT or portfolio ownership.</p>
    </div>
    {confirm ? <>
      <div><strong>Assign to {selected.name} by {date(due)}?</strong>
        <ul>{rows.map(row => <li key={row.id}>{row.name}{row.caller ? " (currently " + row.callerName + ")" : ""}</li>)}</ul>
      </div>
      <div className={styles.actions}>
        <button className={styles.primary} disabled={busy} onClick={() => save(body)}>{busy ? "Saving..." : "Confirm assignments"}</button>
        <button disabled={busy} onClick={() => setConfirm(false)}>Back</button>
      </div>
    </> : <>
      <label>Assign to
        <select value={caller} onChange={e => setCaller(e.target.value)}>
          <option value="">Choose caller</option>
          {list.callers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>Due date<input type="date" min={today} value={due} onChange={e => setDue(e.target.value)} /></label>
      <div className={styles.actions}>
        <button className={styles.primary} disabled={!body || !due || due < today} onClick={() => setConfirm(true)}>Review assignments</button>
        <button onClick={cancel}>Clear</button>
      </div>
    </>}
  </section>;
}

function TeamTable({ rows, choose }) {
  const team = new Map();
  for (const row of rows) {
    if (!row.caller) continue;
    if (!team.has(row.caller)) team.set(row.caller,[]);
    team.get(row.caller).push(row);
  }
  if (!team.size) return null;
  return <details className={styles.team} open>
    <summary>Progress by caller</summary>
    <div className={styles.scroll}>
      <table>
        <thead><tr><th>Caller</th><th>Assigned</th><th>Ready</th><th>Follow-ups</th><th>Completed</th><th>No action</th><th>Qualification only</th><th>Needs attention</th></tr></thead>
        <tbody>{[...team].sort((a,b) => a[1][0].callerName.localeCompare(b[1][0].callerName)).map(([id,items]) => {
          const counts = teamCounts(items);
          return <tr key={id}><th><button onClick={() => choose(String(id))}>{items[0].callerName}</button></th>
            {["all","ready","followup","done","closed","qualified","review"].map(key =>
              <td key={key} data-label={key === "all" ? "Assigned" : teamViews[key]}>{counts[key]}</td>)}</tr>;
        })}</tbody>
      </table>
    </div>
    <p>Totals cover the selected list across all callers. Each assignment counts once. Completed calls exclude app-only closures and qualification decisions.</p>
  </details>;
}

export default function TeamOutreach() {
  const [data,setData] = useState(null);
  const [error,setError] = useState(""), [notice,setNotice] = useState("");
  const [loading,setLoading] = useState(true), [saving,setSaving] = useState(false);
  const [source,setSource] = useState(""), [caller,setCaller] = useState("");
  const [query,setQuery] = useState(""), [view,setView] = useState("all"), [page,setPage] = useState(0);
  const [selection,setSelection] = useState([]);
  const controller = useRef(null), writing = useRef(false);
  const listTop = useRef(null);
  function reset() { setSelection([]); setPage(0); }
  async function load(expected) {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true); setNotice(""); setError(""); reset();
    try {
      const response = await requestProjectOutreach(endpoint,{signal:current.signal});
      if (current.signal.aborted) return;
      const rows = teamRows(response);
      setData({ ...response, rows });
      if (expected) {
        const confirmed = expected.people.every(p => rows.some(row => row.source === expected.project &&
          row.constituentId === p.constituentId && row.version === p.version + 1 &&
          row.caller === expected.assigneeId && row.due === expected.dueDate));
        if (!confirmed) throw new Error("Check saved assignments");
        setNotice("Confirmed: " + expected.people.length + (expected.people.length === 1 ? " call assignment" : " call assignments") + " saved in the app. NXT was not changed.");
        setSource(expected.project); setCaller(String(expected.assigneeId)); setQuery(""); setView("all");
      }
    } catch (e) {
      if (current.signal.aborted) return;
      setData(null);
      setError(e.status === 403 ? "Team outreach is for managers in their own workspace."
        : expected ? "We could not confirm the changes. Reload and check each assignment before trying again."
        : "Team outreach could not load. Reload to check your assignments.");
    } finally { if (!current.signal.aborted) setLoading(false); }
  }
  useEffect(() => { load(); return () => controller.current?.abort(); }, []);
  async function save(body) {
    if (writing.current || !body) return;
    writing.current = true; setSaving(true); setNotice("");
    const signal = controller.current.signal;
    try {
      const result = await requestProjectOutreach(endpoint,{method:"POST",signal,
        headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if (signal.aborted) return;
      if (result.changed !== body.people.length) throw new Error("Unconfirmed");
      await load(body);
    } catch (e) {
      if (signal.aborted) return;
      reset(); setData(null);
      setError(e.status === 409 ? "These assignments changed. Reload before selecting people again."
        : "We could not confirm the save. Reload and check the list before trying again.");
    } finally { writing.current = false; setSaving(false); }
  }
  const list = data?.lists.find(l => l.key === source);
  const sourceRows = (data?.rows || []).filter(row => !source || row.source === source);
  const callers = [...new Map(sourceRows.filter(r => r.caller).map(r => [String(r.caller),r.callerName]))]
    .sort((a,b) => a[1].localeCompare(b[1]));
  const rows = sourceRows.filter(row => (!caller || caller === String(row.caller)) &&
    [row.name,row.callerName,row.title,row.outcomeLabel,row.qualification,row.reason].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const counts = teamCounts(rows);
  const filtered = rows.filter(row => view === "all" || (view === "overdue" ? row.overdue : row.status === view));
  const visible = filtered.slice(page*pageSize,(page+1)*pageSize);
  const selected = filtered.filter(row => selection.includes(row.id));
  const selectedList = data?.lists.find(l => l.key === selected[0]?.source);
  const busy = loading || saving;
  function focusList() { listTop.current?.focus(); }
  function chooseCaller(value) { reset(); setView("all"); setCaller(value); setQuery(""); }
  return <main className={styles.page} aria-busy={busy}>
    <a href="/tasks">Back to My Tasks</a>
    <header>
      <div><p className={styles.kicker}>Assignments &amp; progress</p>
        <h1>Team outreach</h1>
        {data && <p>As of {new Date(data.checkedAt).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/New_York"})} Eastern / {date(data.today)}</p>}
      </div>
      <div className={styles.actions}>
        <button disabled={busy} onClick={() => load()}>Reload</button>
        {data && <a className={styles.primary} href="/prospect-pool?team=new">Add a Pool prospect</a>}
      </div>
    </header>
    {loading && <p role="status">Checking saved assignments...</p>}
    {error && <p role="alert" className={styles.alert}>{error}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {data && !loading && <>
      <fieldset disabled={busy} className={styles.filters}>
        <label>List<select value={source} onChange={event => {setSource(event.target.value);chooseCaller("");}}>
          <option value="">All lists</option>
          {data.lists.map(l => <option key={l.key} value={l.key}>{l.title}</option>)}
        </select></label>
        <label>Caller<select value={caller} onChange={event => { reset(); setCaller(event.target.value);setView("all"); }}>
          <option value="">All callers</option>
          {callers.map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Find a person or outcome<input type="search" value={query} placeholder="Name, voicemail, declined..." onChange={e => { reset();setQuery(e.target.value); }} /></label>
      </fieldset>
      {list && list.key !== POOL_CALLS && <a href={projectLink(source)}>Manage this list, add people or edit instructions</a>}
      {data.lists.filter(l => l.needsReview && (!source || l.key === source)).map(l =>
        <p key={l.key} className={styles.alert}><a href={projectLink(l.key)}>{l.title}</a> needs a list check. Some people may not appear.</p>)}
      <TeamTable rows={sourceRows} choose={chooseCaller} />
      <section ref={listTop} tabIndex={-1} aria-label="Assignment status">
        <div className={styles.totals}>
          {Object.entries(teamViews).map(([key,label]) => <button key={key} disabled={busy} aria-pressed={key===view}
            onClick={() => {reset();setView(key);}}>
            <strong>{counts[key]}</strong>{label}
          </button>)}
        </div>
        {counts.overdue > 0 && <button className={styles.overdue} disabled={busy} aria-pressed={view==="overdue"}
          onClick={() => {reset();setView("overdue");}}>Show {counts.overdue} overdue</button>}
        <h2>{view === "overdue" ? "Overdue" : teamViews[view]} ({filtered.length})</h2>
        <p>Select unstarted calls from one project to assign a caller and due date. Review Pool changes separately because they may update NXT.</p>
      </section>
      {selected.length > 0 && <AssignCalls key={selection.join("|")} list={selectedList} rows={selected}
        today={data.today} busy={busy} cancel={reset} save={save} />}
      {!visible.length && <p className={styles.notice}>No assignments match this view.</p>}
      {visible.length > 0 && <section aria-label="Assignments" className={styles.rows}>
        {list && list.key !== POOL_CALLS && visible.some(r => r.assignable) &&
          <button disabled={busy} onClick={() => setSelection(visible.filter(r=>r.assignable).map(r=>r.id))}>Select available calls on this page</button>}
        {visible.map(row => <article key={row.id} aria-label={row.name}>
          <div>
            {row.assignable ? <label className={styles.select}>
              <input type="checkbox" checked={selection.includes(row.id)}
                disabled={busy || (!!selectedList && selectedList.key !== row.source)}
                onChange={e => setSelection(e.target.checked ? [...selection,row.id] : selection.filter(id => id!==row.id))} />
              {row.name}
            </label> : <strong>{row.name}</strong>}
            <small>{row.title}</small>
          </div>
          <div>{row.caller ? row.callerName : "Choose a caller"}
            {row.due && row.stage !== "complete" && <small className={row.overdue ? styles.late : undefined}>
              {row.overdue ? "Overdue / " : ""}{row.stage === "follow_up" ? "Call again " : "Due "}{date(row.due)}</small>}
          </div>
          <div><strong>{teamViews[row.status]}</strong>
            {row.outcomeLabel && <small>{row.outcomeLabel} {date(row.date)}</small>}
            {row.nxt && <small>{row.nxt}</small>}
            {row.hold && <small>{row.hold}</small>}
            {row.qualification && <small>{row.qualification}</small>}
            {row.reason && <details><summary>Reason</summary>{row.reason}</details>}
          </div>
          <a href={row.poolId ? "/prospect-pool?team="+row.poolId : projectLink(row.source)}>
            {row.poolId ? "Review in Pool" : "Open list"}
          </a>
        </article>)}
      </section>}
      {filtered.length > pageSize && <nav className={styles.actions} aria-label="Assignment pages">
        <button disabled={busy || !page || !!selection.length} onClick={() => {setPage(page-1);focusList();}}>Previous</button>
        Page {page+1} of {Math.ceil(filtered.length/pageSize)}
        <button disabled={busy || (page+1)*pageSize >= filtered.length || !!selection.length} onClick={() => {setPage(page+1);focusList();}}>Next</button>
      </nav>}
    </>}
  </main>;
}
