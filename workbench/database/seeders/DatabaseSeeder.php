<?php

namespace Workbench\Database\Seeders;

use Illuminate\Database\Seeder;
use Workbench\App\Models\Person;
use Workbench\App\Models\Task;

/**
 * A small bakery that is about to open its second shop.
 */
class DatabaseSeeder extends Seeder
{
    protected const PEOPLE = [
        'Ines Moreau' => 'Owner',
        'Tomas Lindqvist' => 'Head baker',
        'Amara Okafor' => 'Shop manager',
        'Jonas Weber' => 'Builder',
        'Priya Raman' => 'Marketing',
    ];

    protected const INVITED = [
        'Lucia Ferri' => 'Pastry chef',
        'Noah Kim' => 'Barista',
        'Sanne de Vries' => 'Bookkeeper',
    ];

    protected const TASKS = [
        'Sign the lease for Mill Street', 'Measure the kitchen for the deck oven', 'Get three quotes for the counter',
        'Register the new address', 'Choose the floor tiles', 'Test the water pressure', 'Order the deck oven',
        'Book the electrician', 'Move the sourdough starter', 'Draw the shop layout', 'Order flour for the first month',
        'Compare card readers', 'Paint the front door', 'Design the window lettering', 'Hire two morning bakers',
        'Write the opening week menu', 'Order proofing baskets', 'Set up the coffee machine', 'Buy a second mixer',
        'Plan the delivery route', 'Fix the back door lock', 'Install the extractor hood', 'Train the new baristas',
        'Photograph the pastries', 'Order paper bags', 'Agree on opening hours', 'Test the croissant recipe at Mill Street',
        'Arrange the bin collection', 'Hang the shelves behind the counter', 'Pass the fire inspection',
        'Pass the hygiene inspection', 'Set up the till', 'Print the price cards', 'Order aprons', 'Clean the windows',
        'Send the invitations for the opening', 'Bake a full test batch', 'Update the website', 'Tell the neighbours',
        'Stock the fridge', 'Label the allergens', 'Do a practice morning', 'Order flowers for the counter',
        'Plan the queue outside', 'Open the doors',
    ];

    protected const COMMENTS = [
        'I can do this on Thursday if nobody else gets to it first.',
        'Waiting for a reply from the supplier. They promised one by Friday.',
        'Done at the old shop last year, the notes are in the blue folder.',
    ];

    public function run(): void
    {
        foreach (self::PEOPLE as $name => $role) {
            Person::create(['name' => $name, 'role' => $role, 'joined_at' => now()]);
        }

        foreach (self::INVITED as $name => $role) {
            Person::create(['name' => $name, 'role' => $role]);
        }

        foreach (self::TASKS as $index => $title) {
            $task = Task::create([
                'title' => $title,
                'description' => 'Part of getting the second shop ready. Step '.($index + 1).' of '.count(self::TASKS).'.',
                'assignee_id' => $index % count(self::PEOPLE) + 1,
                'done' => $index < 12,
                'read_at' => $index % 3 === 0 ? null : now(),
            ]);

            foreach (array_slice(self::COMMENTS, 0, $index % 4) as $offset => $body) {
                $task->comments()->create([
                    'author_id' => ($index + $offset) % count(self::PEOPLE) + 1,
                    'body' => $body,
                    'created_at' => now()->subDays(3 - $offset),
                ]);
            }
        }
    }
}
