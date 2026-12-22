import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { sampleData } from './servers.js'

export default function setup() {
  writeFileSync(sampleData, '')
  execFileSync('php', ['vendor/bin/testbench', 'workbench:build'], {
    cwd: '..',
    env: { ...process.env, DB_DATABASE: sampleData },
  })
}
