/**
 * Updates a task in the list behind a modal, when the page has one. The list loads page by
 * page while scrolling, so loading its tasks again would only update the first of them.
 */
export const updateTaskInList = (router, id, changes) => router.replaceProp('tasks', (tasks) => tasks && {
  ...tasks,
  data: tasks.data.map((task) => task.id === id ? { ...task, ...changes } : task),
})
