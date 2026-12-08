import React from 'react'
import { describe, it, expect } from 'vitest'
import { screen, waitFor, fireEvent } from '@testing-library/react'
import { mockApi, renderForm } from './helpers.jsx'
import ApplicationForm from '../forms/ApplicationForm.jsx'
import ProofStatusPanel from '../components/ProofStatusPanel.jsx'

const proof = { id: 1, day: '2026-12-05', format_label: 'PDF', period_label: '01.11.2026 bis 30.11.2026' }
const base = { id: 7, company: 'Acme', role: 'Dev', status: 'applied', url: '', notes: '', tags: [], applied_at: '2026-11-01' }

describe('Nachweis-Historie in der Oberfläche (F3)', () => {
  it('warnt bei geändertem Datum einer eingereichten Bewerbung und speichert erst beim zweiten Klick', async () => {
    const api = mockApi()
    const { user } = renderForm(<ApplicationForm item={{ ...base, proof_submissions: [proof] }} onSaved={() => {}} onCancel={() => {}} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Beworben am:'), { target: { value: '2026-11-09' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Nachweis vom 05.12.2026')
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }))
    expect(api.updateApplication).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Trotzdem speichern' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalled())
    expect(api.updateApplication.mock.calls[0][0]).toMatchObject({ applied_at: '2026-11-09' })
  })

  it('keine Warnung ohne Nachweis oder ohne Datumsänderung', async () => {
    const api = mockApi()
    const { user } = renderForm(<ApplicationForm item={{ ...base, proof_submissions: [] }} onSaved={() => {}} onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText('Beworben am:'), { target: { value: '2026-11-09' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalled())
  })

  it('Dashboard zeigt den Hinweis auf fehlende Nachweise', async () => {
    mockApi({ getProofStatus: async () => [{ from: '2026-11-01', text: 'Nachweis für November noch nicht erstellt' }] })
    renderForm(<ProofStatusPanel onOpenProof={() => {}} />)
    expect(await screen.findByText('Nachweis für November noch nicht erstellt')).toBeInTheDocument()
  })
})
