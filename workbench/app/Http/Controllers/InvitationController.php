<?php

namespace Workbench\App\Http\Controllers;

use Emargareten\InertiaModal\Modal;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Workbench\App\Models\Person;

class InvitationController
{
    public function accept(Person $person): RedirectResponse
    {
        $person->update(['joined_at' => now()]);

        return redirect()->route('invitations.show', $person);
    }

    /**
     * Always shows the people page behind it and closes to that page, wherever it was
     * opened, so that the new person is in the list.
     */
    public function show(Person $person): Modal
    {
        return Inertia::modal('Invitations/Show', ['person' => $person->only('id', 'name', 'role')])
            ->baseRoute('people.index')
            ->refreshBackdrop()
            ->forceBase();
    }
}
