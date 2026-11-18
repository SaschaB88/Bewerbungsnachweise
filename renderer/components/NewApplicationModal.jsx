import React from 'react'
import { useResource } from '../DataStore.jsx'
import Modal from './Modal.jsx'
import ApplicationForm from '../forms/ApplicationForm.jsx'

// Dialog "Neue Bewerbung", erreichbar von überall (Buttons und Strg+N).
export default function NewApplicationModal({ onClose, onCreated }) {
  const tags = useResource('tags').data || []
  return (
    <Modal label="Neue Bewerbung" onClose={onClose} wide>
      <ApplicationForm tagOptions={tags} onSaved={onCreated} onCancel={onClose} />
    </Modal>
  )
}
