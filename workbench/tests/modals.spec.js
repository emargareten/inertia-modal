import { closeTask, expect, holdBack, openTask, taskList, taskPanel, test } from './example.js'

test('a task opens over the list and closes to it', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')

  await expect(page).toHaveURL('/tasks/45')
  await expect(taskPanel(page)).toContainText('No comments on this task.')
  await expect(taskList(page)).toHaveCount(15)

  await closeTask(page)

  await expect(page).toHaveURL('/tasks')
  await expect(taskList(page)).toHaveCount(15)
})

test('the URL of a task shows it over the list', async ({ page }) => {
  await page.goto('/tasks/45')

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(taskList(page)).toHaveCount(15)
  await expect(page.getByText('33 open, 12 done, 15 unread')).toBeVisible()

  await closeTask(page)

  await expect(page).toHaveURL('/tasks')
})

test('the base URL of a modal can be another modal', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Edit task' })

  await page.goto('/tasks/45/edit')

  await expect(dialog.getByLabel('Title')).toHaveValue('Open the doors')
  await expect(taskList(page)).toHaveCount(15)

  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(taskPanel(page)).toBeVisible()
  await expect(page).toHaveURL('/tasks/45')
})

test('a modal that opens from another modal goes back to it', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Priya Raman' })

  await page.goto('/people')
  await page.getByRole('link', { name: 'Priya Raman' }).click()
  await dialog.getByRole('link', { name: 'Open the doors' }).click()

  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Who’s doing what' })).toBeVisible()

  await closeTask(page)

  await expect(dialog.getByRole('heading', { name: 'Priya Raman' })).toBeVisible()
  await expect(page).toHaveURL('/people/5')

  await dialog.getByRole('button', { name: 'Close' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/people')
})

test('back and forward close and open a modal', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')

  await page.goBack()
  await expect(taskPanel(page)).toBeHidden()
  await expect(page).toHaveURL('/tasks')

  await page.goForward()
  await expect(taskPanel(page)).toBeVisible()
  await expect(page).toHaveURL('/tasks/45')
})

test('going back does not open a closed modal again', async ({ page }) => {
  await page.goto('/people')
  await page.getByRole('navigation').getByRole('link', { name: 'Tasks' }).click()
  await openTask(page, 'Open the doors')
  await closeTask(page)
  await expect(page).toHaveURL('/tasks')

  await page.goBack()

  await expect(page).toHaveURL('/people')
  await expect(page.getByRole('heading', { name: 'Who’s doing what' })).toBeVisible()
  await expect(taskPanel(page)).toBeHidden()
})

test('escape closes a panel and a dialog', async ({ page }) => {
  await page.goto('/tasks')
  await openTask(page, 'Open the doors')
  await page.keyboard.press('Escape')

  await expect(taskPanel(page)).toBeHidden()
  await expect(page).toHaveURL('/tasks')

  await page.getByRole('link', { name: 'Add task' }).click()
  await expect(page.getByRole('heading', { name: 'Add a task' })).toBeVisible()
  await page.keyboard.press('Escape')

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL('/tasks')
})

test('the page loads its deferred props when a modal opens before they are there', async ({ page }) => {
  const isForCounts = (url, request) => url.pathname === '/tasks' && request.headers()['x-inertia-partial-data'] === 'stats'
  const counts = await holdBack(page, isForCounts)

  await page.goto('/tasks')
  await counts.requested
  await expect(page.getByText('Counting tasks…')).toBeVisible()
  await openTask(page, 'Order flowers for the counter')
  await expect(taskPanel(page)).toContainText('Waiting for a reply from the supplier.')
  // The task was unread until now. Inertia loses this change when the counts arrive at the same moment.
  await expect(taskList(page).filter({ hasText: 'Order flowers for the counter' })).not.toContainText('Unread')
  await counts.release()

  await expect(page.getByText('33 open, 12 done, 14 unread')).toBeVisible()
  await expect(taskList(page).filter({ hasText: 'Order flowers for the counter' })).not.toContainText('Unread')
})

test('the switch opens the same modal in the other framework', async ({ page, framework }) => {
  const other = framework === 'vue' ? 'React' : 'Vue'

  await page.goto('/tasks/45')
  await page.getByRole('link', { name: other, exact: true }).click()

  await expect(page.locator('[aria-current=true]')).toHaveText(other)
  await expect(taskPanel(page).getByRole('heading', { name: 'Open the doors' })).toBeVisible()
  await expect(page).toHaveURL('/tasks/45')
})

test('the switch does not lead to another site', async ({ page, framework }) => {
  const response = await page.request.get(`/framework/${framework}`, {
    headers: { Referer: 'https://example.com/tasks' },
    maxRedirects: 0,
  })

  expect(response.headers().location).toMatch(/^http:\/\/localhost:\d+\/tasks$/)
})
