import { closeTask, expect, holdBack, openTask, taskList, taskPanel, test } from './example.js'

/**
 * Waits for the deferred props. A request for them that is still running writes its older copy
 * of the session back, and the validation errors and messages of a form are in the session.
 * Call this before opening another modal, since the server still finishes a request that the
 * page has cancelled by then.
 */
const waitForDeferredProps = (page) => expect(page.getByText(/^(Counting tasks|Loading comments)…$/)).toHaveCount(0)

test('a new task is in the list once the modal has closed', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Add a task' })

  await page.goto('/tasks')
  await waitForDeferredProps(page)
  await page.getByRole('link', { name: 'Add task' }).click()
  await dialog.getByLabel('Title').fill('Taste everything')
  await dialog.getByRole('button', { name: 'Add task' }).click()

  await expect(dialog).toContainText('The assignee field is required.')
  await expect(dialog.getByLabel('Title')).toHaveValue('Taste everything')

  await dialog.getByLabel('Assigned to').selectOption('Amara Okafor')
  await dialog.getByRole('button', { name: 'Add task' }).click()

  await expect(page.getByRole('status')).toHaveText('Task added')
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
  await expect(taskList(page).first()).toContainText('Taste everything')
  await expect(page.getByText('34 open, 12 done, 15 unread')).toBeVisible()
})

test('a form that needs nothing from the server opens without a request', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Add a person' })
  const requests = []

  await page.goto('/people')
  page.on('request', (request) => 'x-inertia' in request.headers() && requests.push(request.url()))
  await page.getByRole('button', { name: 'Add person' }).click()

  await expect(dialog.getByLabel('Name')).toBeVisible()
  await expect(page).toHaveURL('/people/create')

  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/people')

  await page.goForward()
  await expect(dialog.getByLabel('Name')).toBeVisible()
  expect(requests).toEqual([])

  await dialog.getByLabel('Name').fill('Noor Haddad')
  await dialog.getByRole('button', { name: 'Add person' }).click()
  await expect(dialog).toContainText('The role field is required.')
  await expect(dialog.getByLabel('Name')).toHaveValue('Noor Haddad')

  await dialog.getByLabel('Role').fill('Baker')
  await dialog.getByRole('button', { name: 'Add person' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/people')
  await expect(page.getByRole('link', { name: 'Noor Haddad' })).toBeVisible()

  // The server answers the same URL.
  await page.goto('/people/create')
  await expect(dialog.getByLabel('Name')).toBeVisible()
})

test('editing a task goes back to the task', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Edit task' })

  await page.goto('/tasks')
  await openTask(page, 'Open the doors')
  await waitForDeferredProps(page)
  await taskPanel(page).getByRole('link', { name: 'Edit' }).click()
  await dialog.getByLabel('Title').fill('')
  await dialog.getByRole('button', { name: 'Save task' }).click()

  await expect(dialog).toContainText('The title field is required.')

  await dialog.getByLabel('Title').fill('Open the shop')
  await dialog.getByRole('button', { name: 'Save task' }).click()

  await expect(page.getByRole('status')).toHaveText('Task saved')
  await expect(taskPanel(page).getByRole('heading', { name: 'Open the shop' })).toBeVisible()
  await expect(page).toHaveURL('/tasks/45')
  await expect(taskList(page).first()).toContainText('Open the shop')

  await closeTask(page)

  await expect(page).toHaveURL('/tasks')
})

test('a change in a modal shows on the page behind it', async ({ page }) => {
  await page.goto('/tasks')
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()
  await openTask(page, 'Open the doors')
  await taskPanel(page).getByRole('button', { name: 'Mark as done' }).click()

  await expect(taskPanel(page).getByRole('button', { name: 'Reopen' })).toBeVisible()
  await expect(page.getByText('32 open, 13 done, 15 unread')).toBeVisible()
  await expect(taskList(page).first().getByText('Open the doors')).toHaveClass(/line-through/)
})

test('a comment is added to the open task', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')
  await waitForDeferredProps(page)
  await taskPanel(page).getByRole('button', { name: 'Add comment' }).click()

  await expect(taskPanel(page)).toContainText('The comment field is required.')

  await taskPanel(page).getByLabel('Comment').fill('See you all at seven.')
  await taskPanel(page).getByRole('button', { name: 'Add comment' }).click()

  await expect(taskPanel(page).getByRole('listitem')).toContainText('See you all at seven.')
  await expect(taskPanel(page).getByLabel('Comment')).toHaveValue('')
})

test('the server closes the modal of a task that is deleted', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')
  await waitForDeferredProps(page)
  await taskPanel(page).getByRole('button', { name: 'Delete' }).click()

  await expect(page.getByRole('status')).toHaveText('Task deleted')
  await expect(taskPanel(page)).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
  await expect(taskList(page).first()).toBeVisible()
  await expect(taskList(page).filter({ hasText: 'Open the doors' })).toHaveCount(0)

  // The task is also gone from the browser history.
  await page.goForward()
  await expect(page).toHaveURL('/tasks')
})

test('the server can redirect to a modal over another page', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Lucia Ferri joined the team' })

  await page.goto('/tasks')

  const people = await holdBack(page, (url, request) => url.pathname === '/people' && 'x-inertia' in request.headers())

  await page.getByRole('button', { name: 'Accept it for them' }).click()

  await expect(dialog).toContainText('They start as pastry chef.')
  await expect(page).toHaveURL('/invitations/6')
  await expect(page.locator('main')).toContainText('Open the doors')

  // The page that it always closes to takes the place of the one it opened over.
  await people.release()

  await expect(page.locator('main')).toContainText('Lucia Ferri')
  await expect(page.locator('main')).not.toContainText('Open the doors')
  await expect(dialog.getByText('They start as pastry chef.')).toBeVisible()
  await expect(page).toHaveURL('/invitations/6')

  await dialog.getByRole('button', { name: 'See the team' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/people')
  await expect(page.getByRole('link', { name: 'Lucia Ferri' })).toBeVisible()
})
