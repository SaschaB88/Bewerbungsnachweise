import React from 'react'
import { parseTagInput, formatTagInput } from '../../src/applicationFilter.mjs'

// Tags als kommagetrennter Text (Review Punkt 11). Vorhandene Tags stehen
// darunter und lassen sich per Klick anhängen.
export default function TagField({ value, onChange, options = [], id }) {
  const current = parseTagInput(value).map(t => t.toLowerCase())
  const suggestions = options.filter(t => !current.includes(t.name.toLowerCase())).slice(0, 12)
  const add = (name) => {
    const list = parseTagInput(value)
    list.push(name)
    onChange({ target: { name: 'tags', type: 'text', value: formatTagInput(list) } })
  }
  return (
    <div className="form-row full">
      <label htmlFor={id}>Tags (mit Komma trennen):</label>
      <input id={id} name="tags" value={value} onChange={onChange} placeholder="z. B. remote, Wunschfirma, Quereinstieg" />
      {suggestions.length > 0 && (
        <div className="tag-list">
          {suggestions.map(t => (
            <button key={t.id} type="button" className="tag tag-suggestion" onClick={() => add(t.name)} title="Tag hinzufügen">+ {t.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}
