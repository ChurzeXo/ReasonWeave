#!/usr/bin/env node
import { runScopeHook } from '../../units/worktree/hooks/scope-hook.mjs';

runScopeHook('codex', process.argv.slice(2));
