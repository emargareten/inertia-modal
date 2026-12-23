import { closeTask, expect, holdBack, taskList, taskPanel, test } from './example.js'

const isList = (url, request) => url.pathname === '/tasks' && 'x-inertia' in request.headers()

test('a modal shows before the page behind it, and stays as it is when that arrives', async ({ page }) => {
  const list = await holdBack(page, isList)
  const comment = taskPanel(page).getByLabel('Comment')

  await page.goto('/tasks/45')
  await list.requested

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(page.locator('main')).toHaveCount(0)

  // The comments load later, but do not wait for the page.
  await expect(taskPanel(page)).toContainText('No comments on this task.')
  await comment.fill('See you all')
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()
  await expect(comment).toBeFocused()
  await comment.press('End')
  await comment.pressSequentially(' at seven.')
  await expect(comment).toHaveValue('See you all at seven.')
  await expect(page).toHaveURL('/tasks/45')
})

test('the form of a modal can be sent before the page behind it arrives', async ({ page }) => {
  const list = await holdBack(page, isList)

  await page.goto('/tasks/45')
  await taskPanel(page).getByLabel('Comment').fill('See you all at seven.')
  await taskPanel(page).getByRole('button', { name: 'Add comment' }).click()

  await expect(taskPanel(page).getByRole('listitem')).toContainText('See you all at seven.')

  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page).getByRole('listitem')).toContainText('See you all at seven.')
})

test('a modal can close before the page behind it arrives', async ({ page }) => {
  const list = await holdBack(page, isList)

  await page.goto('/people')
  await page.goto('/tasks/45')
  await list.requested
  await closeTask(page)
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page)).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')

  await page.goBack()
  await expect(page).toHaveURL('/people')
})

test('going back to a modal that was left early loads the page behind it', async ({ page }) => {
  const list = await holdBack(page, isList)
  const dialog = page.getByRole('dialog', { name: 'Edit task' })

  await page.goto('/tasks/45')
  await list.requested
  await taskPanel(page).getByRole('link', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Title')).toHaveValue('Open the doors')
  await page.goBack()
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect(taskPanel(page)).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

test('a refresh keeps the scroll position of the page behind the modal', async ({ page }) => {
  await page.goto('/tasks')
  await taskList(page).nth(9).getByRole('link').click()
  await expect(taskPanel(page)).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 240))
  // Inertia waits a moment before it remembers the position.
  await expect.poll(() => page.evaluate(() => window.history.state.documentScrollPosition?.top)).toBe(240)

  const list = await holdBack(page, isList)

  await page.reload()
  await list.requested
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(taskList(page)).toHaveCount(15)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(240)
})

test('the browser goes to a page behind the modal that is not an Inertia page', async ({ page }) => {
  await page.goto('/people')
  await page.route('/tasks', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Please sign in</h1>' }))
  await page.goto('/tasks/45')

  await expect(page.getByRole('heading', { name: 'Please sign in' })).toBeVisible()
  await expect(page).toHaveURL('/tasks')

  await page.goBack()
  await expect(page).toHaveURL('/people')
})

test('a message for a modal that is opened directly shows once the page is there', async ({ page }) => {
  await page.goto('/tasks/45')

  // Requests that are still loading would write their older copy of the session back.
  await expect(taskPanel(page)).toContainText('No comments on this task.')
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()

  // Leaves the message in the session, as when a form sends the user to another site and back.
  await page.evaluate(() => fetch('/tasks/45', {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      'X-XSRF-TOKEN': decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)[1]),
    },
    body: JSON.stringify({ title: 'Open the doors', assignee_id: 1 }),
  }))

  const list = await holdBack(page, isList)

  await page.reload()
  await list.requested
  await expect(taskPanel(page)).toBeVisible()
  await list.release()

  await expect(page.getByRole('status')).toHaveText('Task saved')
})
