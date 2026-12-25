<?php

namespace Workbench\App\Http\Controllers;

use Emargareten\InertiaModal\Modal;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Workbench\App\Models\Person;

class PersonController
{
    public function index(): Response
    {
        return Inertia::render('People/Index', [
            'people' => Person::query()
                ->whereNotNull('joined_at')
                ->withCount(['tasks as open_tasks_count' => fn ($query) => $query->where('done', false)])
                ->orderBy('name')
                ->get(['id', 'name', 'role']),
        ]);
    }

    /**
     * Opens over the people page, or over a task, and closes to where it was opened.
     */
    public function show(Person $person): Modal
    {
        return Inertia::modal('People/Show', [
            'person' => $person->only('id', 'name', 'role'),
            'tasks' => $person->tasks()->where('done', false)->latest('id')->take(5)->get(['id', 'title']),
        ])->baseRoute('people.index');
    }

    /**
     * The people page opens this without a request, since it needs nothing from the server. This
     * answers a refresh, a shared link and validation errors.
     */
    public function create(): Modal
    {
        return Inertia::modal('People/Create')->baseRoute('people.index');
    }

    public function store(Request $request): RedirectResponse
    {
        Person::create([
            ...$request->validate([
                'name' => ['required', 'string', 'max:80'],
                'role' => ['required', 'string', 'max:80'],
            ]),
            'joined_at' => now(),
        ]);

        Inertia::flash('message', 'Person added');

        return back();
    }
}
