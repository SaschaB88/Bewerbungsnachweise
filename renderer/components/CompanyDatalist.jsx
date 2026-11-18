import React from 'react'
import { useCompanies } from '../hooks/options.js'

// Vorschläge für das Feld "Unternehmen": vorhandene Firmen werden über den
// Namen wiederverwendet, ein neuer Name legt eine neue Firma an.
export default function CompanyDatalist({ id }) {
  const companies = useCompanies()
  return (
    <datalist id={id}>
      {companies.map(c => <option key={c.id} value={c.name} />)}
    </datalist>
  )
}
