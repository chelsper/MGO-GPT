import { useEffect, useState } from "react";
import { createOutreachPractice } from "@/utils/outreachPractice";
import ProjectOutreachPanel from "./ProjectOutreachPanel";
import styles from "./projectOutreach.module.css";

export default function OutreachPractice() {
  const [session, setSession] = useState(() => ({ ...createOutreachPractice(), key: 0 }));
  useEffect(() => {
    const resume = event => {
      if (event.persisted) setSession(previous => ({ ...createOutreachPractice(), key: previous.key + 1 }));
    };
    window.addEventListener("pageshow", resume);
    return () => window.removeEventListener("pageshow", resume);
  }, []);
  return <main className={styles.practicePage}>
    <a href="/tasks" onClick={event => { if (!window.confirm("Leave practice? Your practice results will be discarded. Real assignments are unchanged.")) event.preventDefault(); }}>Return to My Tasks</a>
    <h1>Practice outreach safely</h1>
    <section className={styles.practiceNotice} aria-label="Practice safety notice">
      <strong>Practice only. No real people, calls, app history or NXT updates.</strong>
      <p>Work through the same cards with fictional examples. Even the NXT submission and action lookup buttons are simulations. Results stay in this tab's memory and disappear when you restart, reload or leave.</p>
      <button type="button" onClick={() => {
        if (window.confirm("Restart practice and discard its temporary results? Real assignments are unchanged."))
          setSession(previous => ({ ...createOutreachPractice(), key: previous.key + 1 }));
      }}>Restart practice</button>
    </section>
    <ProjectOutreachPanel key={session.key} report={session.report} snapshot={session.snapshot} callerMode practice={session} />
  </main>;
}
