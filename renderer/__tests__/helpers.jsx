import React from 'react'
import { vi } from 'vitest'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataProvider } from '../DataStore.jsx'

// Ersetzt die Preload-Brücke window.api durch Mocks. Listen sind leer,
// Speichern gelingt; einzelne Methoden lassen sich überschreiben.
export function mockApi(overrides = {}) {
  const api = {
    listApplications: vi.fn(async () => []),
    listTags: vi.fn(async () => []),
    listCompanies: vi.fn(async () => []),
    listContacts: vi.fn(async () => []),
    listActivities: vi.fn(async () => []),
    getStatusOptions: vi.fn(async () => [
      { value: 'planned', label: 'Geplant' },
      { value: 'applied', label: 'Beworben' },
      { value: 'rejected', label: 'Absage erhalten' },
    ]),
    getActivityTypeOptions: vi.fn(async () => [
      { value: 'interview', label: 'Vorstellungsgespräch' },
      { value: 'other', label: 'Sonstiges' },
    ]),
    getApplicationFieldOptions: vi.fn(async () => ({
      channels: [{ value: 'email', label: 'E-Mail' }],
      sources: ['LinkedIn'],
      workModes: [],
      employmentTypes: [],
      results: [],
    })),
    createApplication: vi.fn(async (p) => ({ id: 1, ...p })),
    updateApplication: vi.fn(async (p) => p),
    createContact: vi.fn(async (p) => ({ id: 1, ...p })),
    updateContact: vi.fn(async (p) => p),
    createCompany: vi.fn(async (p) => ({ id: 1, ...p })),
    updateCompany: vi.fn(async (p) => p),
    createActivity: vi.fn(async (p) => ({ id: 1, ...p })),
    updateActivity: vi.fn(async (p) => p),
    ...overrides,
  }
  window.api = api
  return api
}

export function renderForm(ui) {
  const user = userEvent.setup()
  return { user, ...render(<DataProvider>{ui}</DataProvider>) }
}
