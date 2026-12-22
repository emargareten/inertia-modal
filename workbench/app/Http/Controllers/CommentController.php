<?php

namespace Workbench\App\Http\Controllers;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Workbench\App\Models\Person;
use Workbench\App\Models\Task;

class CommentController
{
    public function store(Request $request, Task $task): RedirectResponse
    {
        $task->comments()->create([
            ...$request->validate(['body' => ['required', 'string', 'max:500']], attributes: ['body' => 'comment']),
            'author_id' => Person::oldest('id')->value('id'),
        ]);

        return back();
    }
}
