import { Head, useForm } from '@inertiajs/react'
import { modalData, useModal } from 'inertia-modal/react'
import ModalDialog from '../../Components/ModalDialog.jsx'

export default function Create() {
  const { close } = useModal()
  const form = useForm({ name: '', role: '' })

  const save = (event) => {
    event.preventDefault()
    form.post('/people', { only: [modalData()], onSuccess: close })
  }

  return (
    <>
      <Head title="Add person" />

      <ModalDialog title="Add a person">
        <form className="mt-5 space-y-4" onSubmit={save}>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Name</span>
            <input type="text" className="field" value={form.data.name} onChange={(event) => form.setData('name', event.target.value)} aria-invalid={Boolean(form.errors.name)} />
            {form.errors.name && <span className="mt-1 block text-red-700">{form.errors.name}</span>}
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Role</span>
            <input type="text" className="field" value={form.data.role} onChange={(event) => form.setData('role', event.target.value)} aria-invalid={Boolean(form.errors.role)} />
            {form.errors.role && <span className="mt-1 block text-red-700">{form.errors.role}</span>}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="button-quiet" onClick={() => close({ refresh: false })}>Cancel</button>
            <button type="submit" className="button" disabled={form.processing}>Add person</button>
          </div>
        </form>
      </ModalDialog>
    </>
  )
}
