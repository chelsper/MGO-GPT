import { useEffect, useRef, useState } from "react";
import { outreachContactRows } from "@/utils/outreachContacts";
import styles from "./projectOutreach.module.css";

export function OutreachPhoneSummary({ person, canCall = false }) {
  const phones = outreachContactRows(person).filter(contact => contact.type === "phone");
  return <p>{phones.length ? phones.map((contact, index) => <span key={`${contact.key}:${contact.value}`}>
    {index > 0 && " / "}
    {contact.label !== "Phone" && `${contact.label}: `}
    {canCall && contact.href
      ? <a className={styles.phoneLink} href={contact.href} aria-label={`Call ${contact.value}`}>{contact.value}</a>
      : contact.value}
  </span>) : "No phone number in the mapped contact columns."}</p>;
}

function ContactRow({ contact, readOnly }) {
  const [status, setStatus] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  async function copy() {
    setStatus("copying");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(contact.value);
      if (active.current) setStatus("copied");
    } catch {
      if (active.current) setStatus("unavailable");
    }
  }
  return <li className={styles.contactRow}>
    <div className={styles.contactValue}>
      <span className={styles.eyebrow}>{contact.label}</span>
      {!readOnly && contact.href
        ? <a className={styles.phoneLink} href={contact.href} aria-label={`Call ${contact.value}`}>{contact.value}</a>
        : <span>{contact.value}</span>}
    </div>
    {!readOnly && <div className={styles.contactActions}>
      <button type="button" disabled={status === "copying"} onClick={copy}
        aria-label={`Copy ${contact.label.toLowerCase()} ${contact.value}`}>
        {status === "copied" ? "Copied" : "Copy"}
      </button>
    </div>}
    {contact.type === "phone" && !contact.href && <small className={styles.contactNote}>Check this number in NXT before dialing; it could not be made into a safe call link.</small>}
    {status && <small className={styles.contactNote} role="status">
      {status === "copied" ? `${contact.label} copied.` : status === "copying" ? "Copying..." : "Copy is unavailable in this browser. Select the displayed text to copy it manually."}
    </small>}
  </li>;
}

export default function OutreachContactDetails({ person, readOnly = false, practice = false, reviewing = false }) {
  const contacts = outreachContactRows(person);
  const hasPhone = contacts.some(contact => contact.type === "phone");
  return <section className={styles.contactDetails} aria-label="Saved contact details">
    {!hasPhone && <p>No phone number in the mapped contact columns. Check contact details before calling.</p>}
    {!!contacts.length && <ul className={styles.contactList}>
      {contacts.map(contact => <ContactRow key={`${contact.key}:${contact.value}`} contact={contact} readOnly={readOnly || reviewing} />)}
    </ul>}
    {!!contacts.length && <small>{practice ? "Fictional contact details. Calling and copying are disabled in practice." : reviewing
      ? "Contact details are shown for reference. Finish checking this saved work before recording another call."
      : readOnly
      ? "Saved contact details for preview only. Call and copy controls are available in the assigned caller's own view."
      : "Select a phone number to open your device's calling app. Copy does not contact anyone. Neither records an outcome or submits an NXT action."}</small>}
  </section>;
}
