<?php

namespace Workbench\App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Task extends Model
{
    protected function casts(): array
    {
        return ['done' => 'boolean', 'read_at' => 'datetime'];
    }

    public function assignee(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function comments(): HasMany
    {
        return $this->hasMany(Comment::class);
    }

    public function scopeMatching(Builder $query, ?string $status, ?string $search): void
    {
        $query
            ->when(in_array($status, ['open', 'done'], true), fn (Builder $query) => $query->where('done', $status === 'done'))
            ->when($search, fn (Builder $query) => $query->where('title', 'like', "%{$search}%"));
    }
}
