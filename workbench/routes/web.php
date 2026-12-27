<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Workbench\App\Http\Controllers\CommentController;
use Workbench\App\Http\Controllers\InvitationController;
use Workbench\App\Http\Controllers\PersonController;
use Workbench\App\Http\Controllers\TaskController;
use Workbench\App\Http\Middleware\HandleInertiaRequests;

Route::middleware(HandleInertiaRequests::class)->group(function () {
    Route::redirect('/', '/tasks');

    // Loads the current page with the other framework. A cookie, since a request that is still
    // loading, such as for deferred props, would write its older copy of the session back.
    Route::get('framework/{framework}', function (Request $request, string $framework) {
        $page = $request->header('referer', '');

        // Any other site can link here, so only go back to a page of this app.
        return redirect(str_starts_with($page, url('/').'/') ? $page : '/tasks')
            ->withCookie(cookie()->forever('framework', $framework));
    })->whereIn('framework', ['vue', 'react'])->name('framework');

    // Pages.
    Route::get('tasks', [TaskController::class, 'index'])->name('tasks.index');
    Route::get('people', [PersonController::class, 'index'])->name('people.index');

    // Modals, each with a URL of its own.
    Route::get('tasks/create', [TaskController::class, 'create'])->name('tasks.create');
    Route::get('tasks/{task}', [TaskController::class, 'show'])->name('tasks.show');
    Route::get('tasks/{task}/edit', [TaskController::class, 'edit'])->name('tasks.edit');
    Route::get('people/create', [PersonController::class, 'create'])->name('people.create');
    Route::get('people/{person}', [PersonController::class, 'show'])->name('people.show');
    Route::get('invitations/{person}', [InvitationController::class, 'show'])->name('invitations.show');

    // Forms.
    Route::post('tasks', [TaskController::class, 'store'])->name('tasks.store');
    Route::put('tasks/{task}', [TaskController::class, 'update'])->name('tasks.update');
    Route::delete('tasks/{task}', [TaskController::class, 'destroy'])->name('tasks.destroy');
    Route::post('tasks/{task}/comments', [CommentController::class, 'store'])->name('comments.store');
    Route::post('people', [PersonController::class, 'store'])->name('people.store');
    Route::post('invitations/{person}', [InvitationController::class, 'accept'])->name('invitations.accept');

    // Only for the tests, since this app has no login. A modal is the page that the user wanted.
    Route::post('login', fn () => redirect('welcome')->withBasePage());
    Route::redirect('welcome', 'tasks/create');
});
