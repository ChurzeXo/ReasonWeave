import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('offline npm prefixes isolate all published commands, including same-version MCP shadows', () => {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'rw 中文 pack-'));
  try {
    const win = process.platform === 'win32';
    const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, npm_config_cache: path.join(cwd, 'cache'),
      npm_config_prefix: cwd, npm_config_userconfig: path.join(cwd, '.npmrc') };
    delete env.REASONWEAVE_DEV_ROOT;
    delete env.npm_config_allow_scripts;
    // Windows npm exports cmd scripts. Only pass simple, validated tokens to cmd.exe.
    const command = (name, args) => {
      if (!win) return [name, args];
      for (const token of [name, ...args]) assert.match(token, /^[a-zA-Z0-9_./-]+$/);
      return [process.env.ComSpec || 'cmd.exe', ['/d', '/c', name + '.cmd', ...args]];
    };
    const npm = (dir, ...args) => execFileSync(...command('npm', args), {
      env, cwd: dir, encoding: 'utf8',
    });
    env.npm_config_pack_destination = cwd;
    npm(root, 'pack', '--silent', '--ignore-scripts');
    delete env.npm_config_pack_destination;
    const archive = pkg.name + '-' + pkg.version + '.tgz';
    const prefixes = ['node-A', 'node-B'];
    const bins = prefixes.map(prefix => path.join(cwd, prefix, win ? '' : 'bin'));
    for (const prefix of prefixes) {
      npm(cwd, 'install', '-g', '--ignore-scripts', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', './' + archive);
    }
    const run = (dirs, name, ...args) => {
      const r = spawnSync(...command(name, args), { cwd, encoding: 'utf8',
        env: { ...env, PATH: [...dirs, path.dirname(process.execPath)].join(path.delimiter) } });
      if (r.error) throw r.error;
      return r;
    };
    for (const name of Object.keys(pkg.bin)) {
      for (const flag of ['--version', '--help']) {
        const r = run(bins, name, flag);
        assert.equal(r.status, 0, name + r.stderr);
        assert.ok((r.stdout + r.stderr).trim(), name);
      }
    }
    for (const dirs of [bins, [...bins].reverse()]) {
      const r = run(dirs, 'lab', 'doctor', '--json');
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const report = JSON.parse(r.stdout);
      assert.equal(report.expected.mode, 'npm');
      assert.equal(report.commands.length, Object.keys(pkg.bin).length);
      assert.equal(report.commands.every(c => c.hit.matches), true);
      assert.ok(report.expected.root.includes(dirs[0] === bins[0] ? 'node-A' : 'node-B'));
    }
    const installed = path.join(cwd,'node-A',...(win ? [] : ['lib']),'node_modules',pkg.name);
    for (const rel of ['units/worktree/delivery.example.json','units/worktree/delivery.mjs',
      'units/skills/catalog/rw-start/SKILL.md','units/skills/catalog/rw-close/SKILL.md',
      'units/mcp-server/src/bridges/session-brief-bridge.mjs']) {
      assert.ok(fs.existsSync(path.join(installed,rel)),rel);
    }
    for (const scenario of ['blank','custom','legacy']) {
      const dir = path.join(cwd,scenario);
      fs.mkdirSync(dir);
      const exec = (cmd,args) => execFileSync(cmd,args,{cwd:dir,encoding:'utf8',
        env:{...env,PATH:[...bins,process.env.PATH].join(path.delimiter)}});
      exec('git',['init','-q','-b','main']);
      const baton = (...args)=>exec(process.execPath,[path.join(installed,pkg.bin.baton),...args]);
      if (scenario !== 'blank') {
        for (const f of ['AGENTS.md','constitution.md','.github/workflows/local.yml','.githooks/pre-commit']) {
          fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});
          fs.writeFileSync(path.join(dir,f),'custom content\n');
        }
      }
      baton('init','--project',scenario);
      const lang = scenario === 'blank' ? 'en' : 'zh';
      if (scenario === 'legacy') {
        fs.appendFileSync(path.join(dir,'AGENTS.md'),
          '<!-- handoff-stub:v2.1 begin -->\n<!-- generated — do not edit -->\n<!-- stub:sha256:a34afaba -->\nold stub\n<!-- handoff-stub:v2.1 end -->\n');
      }
      if(scenario==='legacy'){
        const agentFile=path.join(dir,'AGENTS.md');
        const custom=fs.readFileSync(agentFile,'utf8');
        assert.throws(()=>baton('install','--project','--lang',lang));
        assert.equal(fs.readFileSync(agentFile,'utf8'),custom);
        fs.writeFileSync(agentFile,'custom content\n');
      }
      baton('install','--project','--lang',lang);
      const agent = path.join(dir,'AGENTS.md');
      const before = fs.readFileSync(agent,'utf8');
      assert.equal(before.match(/handoff-stub:v2.1 begin/g)?.length,1);
      assert.match(before,/reasonweave_delivery_status/);
      assert.match(before,lang === 'en' ? /Project workspace policy/ : /工作区治理（按项目启用）/);
      assert.doesNotMatch(before,/old stub/);
      baton('install','--project','--lang',lang);
      assert.equal(fs.readFileSync(agent,'utf8'),before);
      if (scenario !== 'blank') {
        assert.match(before,/custom content/);
        for (const f of ['constitution.md','.github/workflows/local.yml','.githooks/pre-commit'])
          assert.equal(fs.readFileSync(path.join(dir,f),'utf8'),'custom content\n');
      }
      if (scenario === 'legacy') {
        exec('git',['-c','user.name=Test','-c','user.email=test@example.com','commit','--allow-empty','-m','seed']);
        exec('git',['worktree','add','--detach',path.join(cwd,'external tree')]);
        fs.mkdirSync(path.join(dir,'.reasonweave'));
        fs.writeFileSync(path.join(dir,'.reasonweave','delivery.json'),'{"version":0}');
        const r = spawnSync(process.execPath,[path.join(installed,pkg.bin['baton-worktree']),'delivery','--json'],{cwd:dir,env,encoding:'utf8'});
        assert.equal(r.status,1);
        assert.deepEqual(JSON.parse(r.stdout).blockers,['POLICY']);
      }
    }
    const old = path.join(cwd, '.local', 'bin');
    fs.mkdirSync(old, { recursive: true });
    const alias = path.join(old, win ? 'rw-mcp.cmd' : 'rw-mcp');
    if (win) fs.writeFileSync(alias, `@node "${path.join(bins[1], 'node_modules', pkg.name, pkg.bin['rw-mcp'])}" %*\r\n`);
    else fs.symlinkSync(path.join(bins[1], 'rw-mcp'), alias);
    const r = run([old, ...bins], 'lab', 'doctor', '--json');
    assert.equal(r.status, 1, r.stdout);
    const report = JSON.parse(r.stdout);
    const conflict = report.commands.find(c => c.name === 'rw-mcp');
    assert.equal(conflict.severity, 'error');
    assert.equal(conflict.hit.version, report.expected.version);
    assert.notEqual(conflict.hit.root, report.expected.root);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
});
