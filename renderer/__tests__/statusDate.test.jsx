import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor, fireEvent } from '@testing-library/react'
import { mockApi, renderForm } from './helpers.jsx'
import StatusQuickSelect from '../components/StatusQuickSelect.jsx'
import ApplicationDetailPanel from '../components/ApplicationDetailPanel.jsx'
import ApplicationForm from '../forms/ApplicationForm.jsx'
import { ToastContext } from '../appContext.js'

const options = [
  { value: 'planned', label: 'Geplant' },
  { value: 'applied', label: 'Beworben' },
  { value: 'rejected', label: 'Absage erhalten' },
]

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('Statuswechsel mit Datum (F2)', () => {
  const app = { id: 4, company: 'Acme', status: 'applied', applied_at: '2026-11-01' }

  it('Schnellwechsel fragt das Datum ab (Standard heute) und sendet es mit', async () => {
    const api = mockApi()
    const { user } = renderForm(<StatusQuickSelect app={app} options={options} />)
    await user.selectOptions(screen.getByLabelText('Status für Acme ändern'), 'rejected')
    expect(api.updateApplication).not.toHaveBeenCalled()
    const date = screen.getByLabelText('Datum des Statuswechsels für Acme')
    expect(date).toHaveValue(today())
    fireEvent.change(date, { target: { value: '2026-11-05' } })
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalledWith({ id: 4, status: 'rejected', status_changed_at: '2026-11-05' }))
  })

  it('Abbrechen verwirft die Auswahl', async () => {
    const api = mockApi()
    const { user } = renderForm(<StatusQuickSelect app={app} options={options} />)
    await user.selectOptions(screen.getByLabelText('Status für Acme ändern'), 'rejected')
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(api.updateApplication).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Status für Acme ändern')).toHaveValue('applied')
  })

  it('Verlassen von „Geplant“ setzt das Bewerbungsdatum auf das gewählte Datum', async () => {
    const api = mockApi()
    const planned = { id: 5, company: 'Beta', status: 'planned', applied_at: null }
    const { user } = renderForm(<StatusQuickSelect app={planned} options={options} />)
    await user.selectOptions(screen.getByLabelText('Status für Beta ändern'), 'applied')
    fireEvent.change(screen.getByLabelText('Datum des Statuswechsels für Beta'), { target: { value: '2026-11-03' } })
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalledWith({ id: 5, status: 'applied', status_changed_at: '2026-11-03', applied_at: '2026-11-03' }))
  })

  it('Formular zeigt das Datumsfeld nur bei geändertem Status und sendet es', async () => {
    const api = mockApi()
    const item = { id: 7, company: 'Acme', role: 'Dev', status: 'applied', url: '', notes: '', tags: [], applied_at: '2026-11-01' }
    const { user } = renderForm(<ApplicationForm item={item} onSaved={() => {}} onCancel={() => {}} />)
    expect(screen.queryByLabelText('Statuswechsel am:')).not.toBeInTheDocument()
    await screen.findByRole('option', { name: 'Absage erhalten' })
    await user.selectOptions(screen.getByLabelText('Status*:'), 'rejected')
    fireEvent.change(screen.getByLabelText('Statuswechsel am:'), { target: { value: '2026-11-04' } })
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalled())
    expect(api.updateApplication.mock.calls[0][0]).toMatchObject({ status: 'rejected', status_changed_at: '2026-11-04' })
  })

  it('Detailansicht: Datum eines Historie-Eintrags korrigieren', async () => {
    const full = {
      application: {
        id: 9, company: 'Acme', status: 'rejected', created_at: '2026-11-01T10:00:00.000Z', applied_at: '2026-11-01',
        status_history: [
          { from: null, to: 'applied', at: '2026-11-01T10:00:00.000Z' },
          { from: 'applied', to: 'rejected', at: '2026-11-10T12:00:00.000Z' },
        ],
      },
      activities: [], contacts: [], documents: [], tags: [], company: null, other_applications: [],
    }
    const api = mockApi({ getApplicationFull: vi.fn(async () => full), updateStatusHistoryEntry: vi.fn(async () => ({ changes: 1 })) })
    const toast = vi.fn()
    const { user } = renderForm(<ToastContext.Provider value={toast}><ApplicationDetailPanel applicationId={9} onClose={() => {}} /></ToastContext.Provider>)
    await screen.findByText('Status: Beworben → Absage erhalten')
    const buttons = screen.getAllByRole('button', { name: 'Datum ändern' })
    expect(buttons).toHaveLength(2)
    // Zeitstrahl: neueste zuerst, also gehört der erste Knopf zur Absage (Index 1).
    await user.click(buttons[0])
    fireEvent.change(screen.getByLabelText('Datum des Statuswechsels'), { target: { value: '2026-11-06' } })
    await user.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(api.updateStatusHistoryEntry).toHaveBeenCalledWith({ id: 9, index: 1, at: '2026-11-06' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Datum des Statuswechsels geändert'))
  })
})
