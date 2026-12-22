<?php

use Illuminate\Support\Facades\Route;
use Workbench\App\Http\Controllers\CommentController;
use Workbench\App\Http\Controllers\InvitationController;
use Workbench\App\Http\Controllers\PersonController;
use Workbench\App\Http\Controllers\TaskController;
use Workbench\App\Http\Middleware\HandleInertiaRequests;

Route::middleware(HandleInertiaRequests::class)->group(function () {
    Route::redirect('/', '/tasks');

    // Pages.
    Route::get('tasks', [TaskController::class, 'index'])->name('tasks.index');
    Route::get('people', [PersonController::class, 'index'])->name('people.index');

    // Modals, each with a URL of its own.
    Route::get('tasks/create', [TaskController::class, 'create'])->name('tasks.create');
    Route::get('tasks/{task}', [TaskController::class, 'show'])->name('tasks.show');
    Route::get('tasks/{task}/edit', [TaskController::class, 'edit'])->name('tasks.edit');
    Route::get('people/{person}', [PersonController::class, 'show'])->name('people.show');
    Route::get('invitations/{person}', [InvitationController::class, 'show'])->name('invitations.show');

    // Forms.
    Route::post('tasks', [TaskController::class, 'store'])->name('tasks.store');
    Route::put('tasks/{task}', [TaskController::class, 'update'])->name('tasks.update');
    Route::post('tasks/{task}/comments', [CommentController::class, 'store'])->name('comments.store');
    Route::post('invitations/{person}', [InvitationController::class, 'accept'])->name('invitations.accept');
});
