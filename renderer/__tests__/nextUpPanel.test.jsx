import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { mockApi, renderForm } from './helpers.jsx'
import NextUpPanel from '../components/NextUpPanel.jsx'
import { ToastContext } from '../appContext.js'

const item = (kind, extra = {}) => ({
  key: `${kind}:1`, kind, label: kind === 'follow_up' ? 'Nachfassen' : 'Frist', bucket: 'overdue',
  day: '2026-11-10', when: 'fällig seit 3 Tagen', application_id: 1, company: 'Acme', role: null, ...extra,
})

function reminders(items) {
  return { groups: { overdue: items, today: [], week: [], hint: [] }, counts: {}, total: items.length }
}

describe('Als Nächstes: Erinnerungen abhaken und verschieben', () => {
  it('bietet die Aktionen nur bei Nachfass-Einträgen an', async () => {
    mockApi({ getReminders: vi.fn(async () => reminders([item('follow_up'), item('deadline', { key: 'deadline:2' })])) })
    renderForm(<NextUpPanel />)
    await screen.findByText('Nachfassen')
    expect(screen.getAllByRole('button', { name: 'Erledigt' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '+3 Tage' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '+1 Woche' })).toHaveLength(1)
  })

  it.each([['Erledigt', 'done'], ['+3 Tage', 'snooze3'], ['+1 Woche', 'snooze7']])('%s ruft die Aktion %s auf', async (label, action) => {
    const api = mockApi({
      getReminders: vi.fn(async () => reminders([item('follow_up')])),
      actOnReminder: vi.fn(async () => ({ action })),
    })
    const toast = vi.fn()
    const { user } = renderForm(<ToastContext.Provider value={toast}><NextUpPanel /></ToastContext.Provider>)
    await user.click(await screen.findByRole('button', { name: label }))
    await waitFor(() => expect(api.actOnReminder).toHaveBeenCalledWith({ applicationId: 1, action }))
    await waitFor(() => expect(api.getReminders).toHaveBeenCalledTimes(2))
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Acme'))
  })

  it('zeigt Fehler als Toast', async () => {
    mockApi({
      getReminders: vi.fn(async () => reminders([item('follow_up_hint', { key: 'h:1' })])),
      actOnReminder: vi.fn(async () => { throw new Error('kaputt') }),
    })
    const toast = vi.fn()
    const { user } = renderForm(<ToastContext.Provider value={toast}><NextUpPanel /></ToastContext.Provider>)
    await user.click(await screen.findByRole('button', { name: 'Erledigt' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'))
  })
})
