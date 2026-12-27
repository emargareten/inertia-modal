<?php

namespace Workbench\App\Http\Controllers;

use Emargareten\InertiaModal\Modal;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\Response as HttpResponse;
use Workbench\App\Models\Comment;
use Workbench\App\Models\Person;
use Workbench\App\Models\Task;

class TaskController
{
    public function index(Request $request): Response
    {
        $status = $request->query('status');
        $search = $request->query('search');

        return Inertia::render('Tasks/Index', [
            'filters' => ['status' => $status ?? 'all', 'search' => $search ?? ''],
            // Loads more tasks while scrolling, also behind an open modal.
            'tasks' => Inertia::scroll(fn () => Task::query()
                ->with('assignee:id,name')
                ->matching($status, $search)
                ->latest('id')
                ->paginate(15)
                ->withQueryString()
                ->through(fn (Task $task) => [
                    ...$task->only('id', 'title', 'done', 'assignee'),
                    'unread' => $task->read_at === null,
                ])),
            // Loads after the page, also when a modal opens before it is there.
            'stats' => Inertia::defer(function () {
                $this->pretendToBeSlow();

                return [
                    'open' => Task::where('done', false)->count(),
                    'done' => Task::where('done', true)->count(),
                    'unread' => Task::whereNull('read_at')->count(),
                ];
            }),
        ]);
    }

    public function show(Task $task): Modal
    {
        if ($task->read_at === null) {
            $task->update(['read_at' => now()]);
        }

        return Inertia::modal('Tasks/Show', [
            'task' => $task->load('assignee:id,name,role'),
            'comments' => Inertia::defer(function () use ($task) {
                $this->pretendToBeSlow();

                return $task->comments()->with('author:id,name')->oldest('id')->get()->map(fn (Comment $comment) => [
                    ...$comment->only('id', 'body', 'author'),
                    'when' => $comment->created_at->diffForHumans(),
                ]);
            }),
        ])->baseRoute('tasks.index');
    }

    public function create(): Modal
    {
        return Inertia::modal('Tasks/Create', ['people' => $this->people()])->baseRoute('tasks.index');
    }

    public function store(Request $request): RedirectResponse
    {
        Task::create([...$this->validated($request), 'read_at' => now()]);

        Inertia::flash('message', 'Task added');

        return back();
    }

    /**
     * The base URL is another modal, so opening this URL directly shows the form over the
     * task list, and closing it leads to the task.
     */
    public function edit(Task $task): Modal
    {
        return Inertia::modal('Tasks/Edit', [
            'task' => $task,
            'people' => $this->people(),
        ])->baseRoute('tasks.show', $task);
    }

    public function update(Request $request, Task $task): RedirectResponse
    {
        $task->update($this->validated($request));

        Inertia::flash('message', 'Task saved');

        return back();
    }

    /**
     * The modal shows the task that is gone now, so there is nothing to go back to.
     */
    public function destroy(Task $task): HttpResponse
    {
        $task->delete();

        Inertia::flash('message', 'Task deleted');

        return Modal::close('/tasks');
    }

    protected function validated(Request $request): array
    {
        return $request->validate([
            'title' => ['required', 'string', 'max:80'],
            'description' => ['nullable', 'string', 'max:1000'],
            'assignee_id' => ['required', 'exists:people,id'],
            'done' => ['boolean'],
        ], attributes: ['assignee_id' => 'assignee']);
    }

    protected function people(): array
    {
        return Person::whereNotNull('joined_at')->orderBy('name')->get(['id', 'name'])->all();
    }

    /**
     * Leaves enough time to see that something loads later than the rest.
     */
    protected function pretendToBeSlow(): void
    {
        usleep(600_000);
    }
}
