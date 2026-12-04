import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Modal from '../components/Modal.jsx'

function setup(role = 'dialog') {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <Modal label="Test" role={role} onClose={onClose}>
      <input aria-label="Notiz" />
    </Modal>
  )
  return { onClose, user }
}

describe('Modal: ungespeicherte Eingaben (B1-4)', () => {
  it('schließt per Esc sofort, solange nichts eingegeben wurde', async () => {
    const { onClose, user } = setup()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('fragt nach dem Verwerfen, wenn Eingaben vorliegen', async () => {
    const { onClose, user } = setup()
    await user.type(screen.getByLabelText('Notiz'), 'Text')
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Änderungen verwerfen?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }))
    expect(screen.queryByText('Änderungen verwerfen?')).toBeNull()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Verwerfen' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Klick auf den Hintergrund schließt ein Formular nicht', async () => {
    const { onClose, user } = setup()
    await user.click(document.querySelector('.modal-backdrop'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Bestätigungsdialoge schließen per Hintergrundklick', async () => {
    const { onClose, user } = setup('alertdialog')
    await user.click(document.querySelector('.modal-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
