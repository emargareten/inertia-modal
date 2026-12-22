export default function TaskFields({ form: { data, setData, errors }, people }) {
  return (
    <>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Title</span>
        <input
          type="text"
          value={data.title}
          onChange={(event) => setData('title', event.target.value)}
          className="field"
          aria-invalid={Boolean(errors.title)}
        />
        {errors.title && <span className="mt-1 block text-red-700">{errors.title}</span>}
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">Assigned to</span>
        <select
          value={data.assignee_id ?? ''}
          onChange={(event) => setData('assignee_id', Number(event.target.value))}
          className="field"
          aria-invalid={Boolean(errors.assignee_id)}
        >
          <option value="" disabled>Choose a person</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        {errors.assignee_id && <span className="mt-1 block text-red-700">{errors.assignee_id}</span>}
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">Description</span>
        <textarea
          rows="4"
          value={data.description ?? ''}
          onChange={(event) => setData('description', event.target.value)}
          className="field"
        />
        {errors.description && <span className="mt-1 block text-red-700">{errors.description}</span>}
      </label>
    </>
  )
}
