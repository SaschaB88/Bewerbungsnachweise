import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { AddApplicationForm, EditApplicationForm } from '../App.jsx'
import { mockApi, renderForm } from './helpers.jsx'

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('Formular „Neue Bewerbung“', () => {
  it('zeigt Platzhalter und fokussiert das Feld Unternehmen', async () => {
    mockApi()
    renderForm(<AddApplicationForm />)
    const company = screen.getByLabelText('Unternehmen*:')
    expect(company).toHaveAttribute('placeholder', 'z. B. OpenAI')
    expect(company).toHaveFocus()
  })

  it('verlangt ein Unternehmen und speichert dann nicht', async () => {
    const api = mockApi()
    const { user } = renderForm(<AddApplicationForm />)
    await user.type(screen.getByLabelText('Unternehmen*:'), '   ')
    await user.click(screen.getByRole('button', { name: 'Bewerbung speichern' }))
    expect(await screen.findByText('Unternehmen ist erforderlich')).toBeInTheDocument()
    expect(api.createApplication).not.toHaveBeenCalled()
  })

  it('lehnt eine URL ohne http(s) ab', async () => {
    const api = mockApi()
    const { user } = renderForm(<AddApplicationForm />)
    await user.type(screen.getByLabelText('Unternehmen*:'), 'Acme')
    const url = screen.getByLabelText('URL:')
    // Native Prüfung (type=url, pattern) abschalten, damit die eigene Prüfung greift.
    url.closest('form').noValidate = true
    await user.type(url, 'ftp://example.com')
    await user.click(screen.getByRole('button', { name: 'Bewerbung speichern' }))
    expect(await screen.findByText(/gültige URL/)).toBeInTheDocument()
    expect(api.createApplication).not.toHaveBeenCalled()
  })

  it('speichert Pflichtfelder, Tags und belegt beim Statuswechsel das Bewerbungsdatum vor', async () => {
    const api = mockApi()
    const onCreated = vi.fn()
    const { user } = renderForm(<AddApplicationForm onCreated={onCreated} />)
    // Statusliste kommt asynchron über die API.
    await screen.findByRole('option', { name: 'Beworben' })

    await user.type(screen.getByLabelText('Unternehmen*:'), 'Muster GmbH')
    expect(screen.getByLabelText('Beworben am:')).toHaveValue('')
    await user.selectOptions(screen.getByLabelText('Status*:'), 'applied')
    expect(screen.getByLabelText('Beworben am:')).toHaveValue(today())
    await user.type(screen.getByLabelText('Tags (mit Komma trennen):'), 'remote, Wunschfirma')
    await user.click(screen.getByRole('button', { name: 'Bewerbung speichern' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
    const payload = api.createApplication.mock.calls[0][0]
    expect(payload).toMatchObject({
      company: 'Muster GmbH',
      status: 'applied',
      applied_at: today(),
      tags: ['remote', 'Wunschfirma'],
      placement_proposal: false,
      vv_number: '',
    })
    expect(payload.role).toBeUndefined()
    // Nach dem Speichern ist das Formular wieder leer.
    expect(screen.getByLabelText('Unternehmen*:')).toHaveValue('')
  })

  it('zeigt VV-Felder nur bei Vermittlungsvorschlag', async () => {
    const api = mockApi()
    const { user } = renderForm(<AddApplicationForm />)
    expect(screen.queryByLabelText('VV-Nummer:')).not.toBeInTheDocument()
    await user.click(screen.getByLabelText(/Vermittlungsvorschlag/))
    await user.type(screen.getByLabelText('VV-Nummer:'), 'VV-123')
    await user.type(screen.getByLabelText('Unternehmen*:'), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Bewerbung speichern' }))
    await waitFor(() => expect(api.createApplication).toHaveBeenCalled())
    expect(api.createApplication.mock.calls[0][0]).toMatchObject({ placement_proposal: true, vv_number: 'VV-123' })
  })

  it('zeigt Fehler aus dem Backend auf Deutsch an', async () => {
    mockApi({
      createApplication: vi.fn(async () => {
        throw new Error("Error invoking remote method 'create-application': Error: 'company' is required")
      }),
    })
    const { user } = renderForm(<AddApplicationForm />)
    await user.type(screen.getByLabelText('Unternehmen*:'), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Bewerbung speichern' }))
    const error = await screen.findByText(/Unternehmen/, { selector: '.form-error' })
    expect(error.textContent).not.toMatch(/invoking remote method/)
  })
})

describe('Formular „Bewerbung bearbeiten“', () => {
  const item = {
    id: 7, company: 'Acme', role: 'Entwickler', status: 'applied', url: '', notes: '',
    tags: ['remote'], applied_at: '2026-11-01',
  }

  it('sendet den Status nur, wenn er geändert wurde, und leert die Rolle', async () => {
    const api = mockApi()
    const onSaved = vi.fn()
    const { user } = renderForm(<EditApplicationForm item={item} onSaved={onSaved} onCancel={() => {}} />)
    expect(screen.getByLabelText('Unternehmen*:')).toHaveValue('Acme')
    expect(screen.getByLabelText('Tags (mit Komma trennen):')).toHaveValue('remote')
    await user.clear(screen.getByLabelText('Rolle:'))
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const payload = api.updateApplication.mock.calls[0][0]
    expect(payload).toMatchObject({ id: 7, company: 'Acme', role: '', applied_at: '2026-11-01' })
    expect(payload).not.toHaveProperty('status')
  })

  it('sendet einen geänderten Status mit', async () => {
    const api = mockApi()
    const { user } = renderForm(<EditApplicationForm item={item} onSaved={() => {}} onCancel={() => {}} />)
    await screen.findByRole('option', { name: 'Absage erhalten' })
    await user.selectOptions(screen.getByLabelText('Status*:'), 'rejected')
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }))
    await waitFor(() => expect(api.updateApplication).toHaveBeenCalled())
    expect(api.updateApplication.mock.calls[0][0].status).toBe('rejected')
  })

  it('Abbrechen ruft onCancel und speichert nichts', async () => {
    const api = mockApi()
    const onCancel = vi.fn()
    const { user } = renderForm(<EditApplicationForm item={item} onSaved={() => {}} onCancel={onCancel} />)
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(onCancel).toHaveBeenCalled()
    expect(api.updateApplication).not.toHaveBeenCalled()
  })
})
