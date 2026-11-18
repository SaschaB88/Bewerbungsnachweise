import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import ContactForm from '../forms/ContactForm.jsx'
import CompanyForm from '../forms/CompanyForm.jsx'
import ActivityForm from '../forms/ActivityForm.jsx'
import { mockApi, renderForm } from './helpers.jsx'

const applications = [
  { id: 1, company: 'Acme', role: 'Entwickler', company_id: 10 },
  { id: 2, company: 'Beta AG', role: '', company_id: 20 },
]

describe('Kontaktformular', () => {
  it('verlangt einen Namen', async () => {
    const api = mockApi()
    const { user } = renderForm(<ContactForm applications={applications} />)
    await user.type(screen.getByLabelText('Name*:'), '  ')
    await user.click(screen.getByRole('button', { name: 'Kontakt speichern' }))
    expect(await screen.findByText('Name ist erforderlich')).toBeInTheDocument()
    expect(api.createContact).not.toHaveBeenCalled()
  })

  it('prüft den LinkedIn-Link', async () => {
    const api = mockApi()
    const { user } = renderForm(<ContactForm applications={applications} />)
    await user.type(screen.getByLabelText('Name*:'), 'Alex')
    await user.type(screen.getByLabelText('LinkedIn:'), 'javascript:alert(1)')
    await user.click(screen.getByRole('button', { name: 'Kontakt speichern' }))
    expect(await screen.findByText(/LinkedIn muss eine gültige/)).toBeInTheDocument()
    expect(api.createContact).not.toHaveBeenCalled()
  })

  it('speichert Firma und verknüpfte Bewerbungen', async () => {
    const api = mockApi({ listCompanies: vi.fn(async () => [{ id: 20, name: 'Beta AG' }]) })
    const onSaved = vi.fn()
    const { user } = renderForm(<ContactForm applications={applications} onSaved={onSaved} />)
    await screen.findByRole('option', { name: 'Beta AG' })
    await user.type(screen.getByLabelText('Name*:'), ' Alex Doe ')
    await user.selectOptions(screen.getByLabelText('Firma:'), '20')
    await user.click(screen.getByRole('checkbox', { name: 'Beta AG' }))
    await user.click(screen.getByRole('button', { name: 'Kontakt speichern' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.createContact.mock.calls[0][0]).toMatchObject({
      name: 'Alex Doe', company_id: 20, application_ids: [2],
    })
  })

  it('mit fester Bewerbung ohne Auswahlliste', async () => {
    const api = mockApi()
    const { user } = renderForm(<ContactForm fixedApplication={applications[0]} />)
    expect(screen.queryByRole('group', { name: 'Bewerbungen' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Name*:'), 'Kim')
    await user.click(screen.getByRole('button', { name: 'Kontakt speichern' }))
    await waitFor(() => expect(api.createContact).toHaveBeenCalled())
    expect(api.createContact.mock.calls[0][0].application_ids).toEqual([1])
  })
})

describe('Firmenformular', () => {
  it('verlangt einen Namen und eine gültige Website', async () => {
    const api = mockApi()
    const { user } = renderForm(<CompanyForm />)
    const name = screen.getByLabelText('Name*:')
    await user.type(name, ' ')
    await user.click(screen.getByRole('button', { name: 'Firma speichern' }))
    expect(await screen.findByText('Name ist erforderlich')).toBeInTheDocument()

    await user.type(name, 'Muster GmbH')
    await user.type(screen.getByLabelText('Website:'), 'muster.de')
    await user.click(screen.getByRole('button', { name: 'Firma speichern' }))
    expect(await screen.findByText(/Website muss eine gültige/)).toBeInTheDocument()
    expect(api.createCompany).not.toHaveBeenCalled()
  })

  it('bearbeitet eine vorhandene Firma', async () => {
    const api = mockApi()
    const onSaved = vi.fn()
    const item = { id: 5, name: 'Muster GmbH', city: 'Berlin', website: 'https://muster.de' }
    const { user } = renderForm(<CompanyForm item={item} onSaved={onSaved} />)
    expect(screen.getByRole('heading', { name: 'Firma bearbeiten' })).toBeInTheDocument()
    const city = screen.getByLabelText('Ort:')
    await user.clear(city)
    await user.type(city, 'Hamburg')
    await user.click(screen.getByRole('button', { name: 'Firma speichern' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.updateCompany.mock.calls[0][0]).toEqual({
      id: 5, name: 'Muster GmbH', street: '', zip: '', city: 'Hamburg', website: 'https://muster.de', notes: '',
    })
    expect(api.createCompany).not.toHaveBeenCalled()
  })
})

describe('Aktivitätsformular', () => {
  it('ohne Bewerbungen ist Speichern gesperrt', () => {
    mockApi()
    renderForm(<ActivityForm applications={[]} />)
    expect(screen.getByRole('button', { name: 'Aktivität speichern' })).toBeDisabled()
  })

  it('verlangt eine Art', async () => {
    const api = mockApi()
    const { user } = renderForm(<ActivityForm applications={applications} />)
    // Native required-Prüfung umgehen, damit die eigene Meldung erscheint.
    screen.getByLabelText('Art*:').closest('form').noValidate = true
    await user.click(screen.getByRole('button', { name: 'Aktivität speichern' }))
    expect(await screen.findByText('Bitte eine Art auswählen')).toBeInTheDocument()
    expect(api.createActivity).not.toHaveBeenCalled()
  })

  it('zeigt bei „Sonstiges“ die Bezeichnung und speichert ein ISO-Datum', async () => {
    const api = mockApi()
    const onSaved = vi.fn()
    const { user } = renderForm(<ActivityForm applications={applications} onSaved={onSaved} />)
    expect(screen.getByLabelText('Bewerbung*:')).toHaveValue('1')
    expect(screen.queryByLabelText('Bezeichnung:')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Bewerbung*:'), '2')
    await user.selectOptions(screen.getByLabelText('Art*:'), 'other')
    await user.type(screen.getByLabelText('Bezeichnung:'), 'Probearbeit')
    await user.type(screen.getByLabelText('Datum:'), '2026-11-20T10:30')
    await user.click(screen.getByRole('button', { name: 'Aktivität speichern' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const payload = api.createActivity.mock.calls[0][0]
    expect(payload).toMatchObject({ applicationId: 2, type: 'other', typeDetail: 'Probearbeit', notes: null })
    expect(payload.date).toBe(new Date('2026-11-20T10:30').toISOString())
    // Nach dem Speichern bleibt die gewählte Bewerbung stehen, der Rest wird geleert.
    expect(screen.getByLabelText('Bewerbung*:')).toHaveValue('2')
    expect(screen.getByLabelText('Art*:')).toHaveValue('')
  })

  it('sendet beim Bearbeiten keine Bezeichnung für andere Arten', async () => {
    const api = mockApi()
    const item = { id: 3, application_id: 1, type: 'interview', type_detail: 'alt', date: null, notes: 'Notiz' }
    const { user } = renderForm(<ActivityForm applications={applications} item={item} onSaved={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Aktivität bearbeiten' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Aktivität speichern' }))
    await waitFor(() => expect(api.updateActivity).toHaveBeenCalled())
    expect(api.updateActivity.mock.calls[0][0]).toMatchObject({
      id: 3, applicationId: 1, type: 'interview', typeDetail: null, notes: 'Notiz', date: null,
    })
  })
})
