import React from 'react'

// Zusätzliche Bewerbungsfelder (Nachweis beim Amt). Die Auswahllisten kommen
// aus src/applicationFields.js über IPC (useApplicationFieldOptions).

export default function ApplicationExtraFields({ form, onChange, options, idPrefix, showArchived = true }) {
  const id = (name) => `${idPrefix}-${name}`
  const select = (name, label, list) => (
    <div className="form-row">
      <label htmlFor={id(name)}>{label}:</label>
      <select id={id(name)} name={name} value={form[name]} onChange={onChange}>
        <option value="">–</option>
        {list.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
  const text = (name, label, props = {}) => (
    <div className={`form-row${props.full ? ' full' : ''}`}>
      <label htmlFor={id(name)}>{label}:</label>
      <input id={id(name)} name={name} value={form[name]} onChange={onChange} placeholder={props.placeholder} list={props.list} />
    </div>
  )
  const date = (name, label) => (
    <div className="form-row">
      <label htmlFor={id(name)}>{label}:</label>
      <input id={id(name)} type="date" name={name} value={form[name]} onChange={onChange} />
    </div>
  )
  return (
    <>
      <h3 className="form-section-title">Nachweis</h3>
      {date('applied_at', 'Beworben am')}
      {select('channel', 'Art der Bewerbung', options.channels)}
      {text('source', 'Fundstelle', { placeholder: 'z. B. Jobbörse der BA', list: id('sources') })}
      <datalist id={id('sources')}>
        {options.sources.map(s => <option key={s} value={s} />)}
      </datalist>
      {text('reference_number', 'Kennziffer', { placeholder: 'Referenz aus der Anzeige' })}
      <div className="form-row full checkbox">
        <label htmlFor={id('placement_proposal')}>
          <input id={id('placement_proposal')} type="checkbox" name="placement_proposal" checked={form.placement_proposal} onChange={onChange} />
          Vermittlungsvorschlag der Agentur / des Jobcenters
        </label>
      </div>
      {form.placement_proposal && text('vv_number', 'VV-Nummer')}
      {form.placement_proposal && date('vv_response_due', 'Rückmeldung bis')}

      <h3 className="form-section-title">Fristen</h3>
      {date('deadline', 'Bewerbungsschluss')}
      {date('follow_up_at', 'Nachfassen am')}

      <h3 className="form-section-title">Arbeitgeber und Stelle</h3>
      <p className="form-row full panel-subtitle">Die Anschrift nur eintragen, wenn sie von der Anschrift der Firma abweicht (z. B. Niederlassung). Sonst gilt die Firmenanschrift von der Seite „Firmen“.</p>
      {text('employer_street', 'Straße und Hausnummer', { full: true })}
      {text('employer_zip', 'PLZ')}
      {text('employer_city', 'Ort')}
      {text('location', 'Arbeitsort')}
      {select('work_mode', 'Vor Ort / Remote', options.workModes)}
      {select('employment_type', 'Anstellungsart', options.employmentTypes)}
      {text('salary_range', 'Gehaltsrahmen', { placeholder: 'z. B. 50.000–60.000 € p. a.' })}

      <h3 className="form-section-title">Ergebnis</h3>
      {select('result', 'Ergebnis', options.results)}
      {date('closed_at', 'Abgeschlossen am')}
      {showArchived && (
        <div className="form-row full checkbox">
          <label htmlFor={id('archived')}>
            <input id={id('archived')} type="checkbox" name="archived" checked={form.archived} onChange={onChange} />
            Archiviert
          </label>
        </div>
      )}
    </>
  )
}
