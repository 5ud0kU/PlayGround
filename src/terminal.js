/* Interactive NOC shell. Realistic commands against the live simulation state. */
import { S, W, site, device, addLog, saveGame, activeIncidents } from './sim/state.js';
import { resolve, findZone, zoneHealth, ensureDnsState } from './sim/dns.js';
import { pathFor, decisionTable, sessionSummary, establishedSessions, announcePrefix, visibilityPct, bgpHealth, peerIp } from './sim/bgp.js';
import {
  addBgpSession, shutdownSession, resetSession, requestAsn, createService, setMarketing,
} from './actions.js';
import { HARDWARE, SERVICE_TYPES } from './data/catalog.js';
import { IXP, CITY } from './data/world.js';
import { fmtDate, fmtTime, fmtMoney, fmtBps, fmtPct, fmtLatency, fmtNum, clamp, cidrInfo, esc } from './lib/util.js';

let mode = 'exec';       // exec | config | bgp | iface
let cfgSite = null;

export function prompt() {
  if (mode === 'bgp') return `${S.asn ? 'AS' + S.asn.number : 'bgp'}(config-router)#`;
  if (mode === 'config') return `${S.org.name.toLowerCase().replace(/\s+/g, '-')}(config)#`;
  if (mode === 'iface') return `${cfgSite || 'if'}(config-if)#`;
  return `ops@${S.org.name.toLowerCase().replace(/\s+/g, '-')}:~$`;
}

export function resetShell() { mode = 'exec'; cfgSite = null; }

export function statusBar() {
  const inc = activeIncidents().length;
  return `<span class="dim">${fmtDate(S.clock.t)} ${fmtTime(S.clock.t)} UTC</span>  <span class="dim">|</span>  <span class="${inc ? 'err' : 'ok'}">${inc} active incident${inc === 1 ? '' : 's'}</span>  <span class="dim">|</span>  <span class="cyan">${S.asn ? 'AS' + S.asn.number : 'no ASN'}</span>  <span class="dim">|</span>  <span class="${bgpHealth() < 70 ? 'warn' : 'ok'}">BGP ${bgpHealth()}%</span>`;
}

function line(s = '') { return `<div class="term-line">${s}</div>`; }
function esc2(s) { return esc(String(s)); }
function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function lpad(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }

export function runCommand(raw) {
  const input = raw.trim();
  if (!input) return { lines: [] };
  const out = [];
  const parts = input.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const rest = input.slice(parts[0].length).trim();

  if (mode !== 'exec') {
    return configCommand(cmd, parts, rest, out);
  }

  switch (cmd) {
    case 'help': out.push(...help()); break;
    case 'clear': return { clear: true };
    case '?' : out.push(...help()); break;
    case 'about': out.push(line(`<span class="h">INTERNET ARCHITECT</span> — global network simulator`), line('You are operating AS' + (S.asn?.number || '—') + ' from ' + fmtMoney(S.cash) + ' of liquidity.'), line('Type <span class="cyan">help</span> for the command index. Use the side panels for procurement and policy.')); break;
    case 'date': out.push(line(fmtDate(S.clock.t) + ' ' + fmtTime(S.clock.t) + ' UTC · tick ' + S.clock.tick)); break;
    case 'whoami': out.push(line(`${S.org.name} · ${S.asn ? 'AS' + S.asn.number : 'no ASN'} · reputation ${S.org.reputation.toFixed(0)}/100 · stage ${S.org.stage}`)); break;
    case 'status': out.push(...statusCmd()); break;
    case 'ping': out.push(...pingCmd(parts.slice(1), rest)); break;
    case 'traceroute': case 'tracert': out.push(...traceCmd(parts.slice(1))); break;
    case 'mtr': out.push(...mtrCmd(parts.slice(1))); break;
    case 'dig': out.push(...digCmd(parts.slice(1))); break;
    case 'nslookup': out.push(...nslookupCmd(parts.slice(1))); break;
    case 'host': out.push(...nslookupCmd(parts.slice(1))); break;
    case 'curl': out.push(...curlCmd(parts.slice(1))); break;
    case 'whois': out.push(...whoisCmd(parts.slice(1))); break;
    case 'show': out.push(...showCmd(parts.slice(1))); break;
    case 'sh': if (parts[1] === 'ip') out.push(...showCmd(parts.slice(2))); else out.push(line('<span class="warn">% ambiguous command; try show ip bgp summary</span>')); break;
    case 'ip': out.push(...ipCmd(parts.slice(1))); break;
    case 'netstat': case 'ss': out.push(...netstatCmd()); break;
    case 'rpki': out.push(...rpkiCmd(parts.slice(1))); break;
    case 'tcpdump': out.push(...tcpdumpCmd(parts.slice(1))); break;
    case 'ssh': out.push(...sshCmd(parts.slice(1))); break;
    case 'bgp': out.push(...showBgp(parts.slice(1))); break;
    case 'buy': out.push(...buyCmd(parts.slice(1))); break;
    case 'speed': out.push(...speedCmd(parts.slice(1))); break;
    case 'pause': S.clock.paused = true; out.push(line('<span class="dim">simulation paused</span>')); break;
    case 'resume': S.clock.paused = false; out.push(line('<span class="dim">simulation resumed</span>')); break;
    case 'save': out.push(line(saveGame() ? '<span class="ok">Configuration saved to persistent NVRAM.</span>' : '<span class="err">Save failed.</span>')); break;
    case 'enable': mode = 'exec'; out.push(line('')); break;
    case 'configure': case 'conf': case 'config':
      if (parts[1] === 'terminal' || parts[1] === 't' || !parts[1]) { mode = 'config'; out.push(line('<span class="dim">Entering configuration mode. Use “router bgp ' + (S.asn?.number || 'ASN') + '”, “interface …”, or “exit”.</span>')); }
      else out.push(line('<span class="warn">% usage: configure terminal</span>'));
      break;
    case 'exit': out.push(line('<span class="dim">Already at top level.</span>')); break;
    case 'quit': out.push(line('<span class="dim">Session kept alive by NOC supervisor.</span>')); break;
    case 'logout': out.push(line('<span class="dim">Remote shell disabled in operations mode.</span>')); break;
    case 'sudo': out.push(line('<span class="err">ops is in group netops; sudo requires physical console access.</span>')); break;
    case 'ls': out.push(line('alarms/  captures/  configs/  incidents/  rfc-index.txt')); break;
    case 'cat':
      if (parts[1] === 'rfc-index.txt') out.push(line('791  IPv4 · 793 TCP · 1034/1035 DNS · 2131 DHCP · 2328 OSPFv2 · 4271 BGP-4 · 8200 IPv6 · 8446 TLS 1.3 · 9000 QUIC · 9110 HTTP Semantics · 9293 TCP'), line('<span class="dim">Full text available in Governance → Standards Library.</span>'));
      else out.push(line('<span class="dim">cat: ' + esc2(parts[1] || '') + ': No such file</span>'));
      break;
    case 'incident': out.push(...incidentCmd()); break;
    case 'geo': out.push(...geoCmd()); break;
    case 'man': out.push(line('<span class="dim">No manual entries. Try “help”.</span>')); break;
    default:
      out.push(line(`<span class="err">-shell: command not found: ${esc2(cmd)}</span>`), line('<span class="dim">Type “help” for a list of commands.</span>'));
  }
  return { lines: out, mode };
}

function help() {
  return [
    line('<span class="h">NETWORK OPERATIONS SHELL</span> <span class="dim">— Internet Architect</span>'),
    line(''),
    line('<span class="cyan">DIAGNOSTICS</span>   ping &lt;host&gt; · traceroute &lt;host&gt; · mtr &lt;host&gt; · dig [@resolver] &lt;name&gt; [type] [+trace] · nslookup · curl -I &lt;url&gt; · whois &lt;asn|domain|ip&gt;'),
    line('<span class="cyan">ROUTING</span>      show ip bgp [summary|neighbors|&lt;prefix&gt;] · show bgp · rpki validate &lt;prefix&gt; · bgp'),
    line('<span class="cyan">SYSTEM</span>       show interfaces · show version · show dns · ip addr · ip route · netstat · status · incident · geo'),
    line('<span class="cyan">PACKETS</span>      tcpdump -i any port 53 -c 5 · ssh ops@&lt;host&gt;'),
    line('<span class="cyan">CONFIG</span>       configure terminal · router bgp &lt;asn&gt; · neighbor &lt;ip&gt; remote-as &lt;asn&gt; · network &lt;prefix&gt; · write memory'),
    line('<span class="cyan">SIM</span>          speed [1|2|4|8|pause] · save · clear'),
    line('<span class="dim">Use ↑/↓ for history, Tab to complete common commands.</span>'),
  ];
}

function statusCmd() {
  const n = S.network || {};
  return [
    line(`<span class="h">${esc2(S.org.name)}</span> <span class="dim">·</span> ${S.asn ? 'AS' + S.asn.number : '<span class="warn">no ASN</span>'} <span class="dim">·</span> reputation ${S.org.reputation.toFixed(1)} <span class="dim">·</span> cash ${fmtMoney(S.cash)}`),
    line(`sites ${S.sites.length} · devices ${S.devices.length} · services ${S.services.length} · customers ${fmtNum(n.customers || 0)} · regions ${n.regions || 1}`),
    line(`traffic ${fmtBps(n.demand || 0)} of ${fmtBps(n.capacity || 0)} · loss ${fmtPct(n.loss || 0)} · RTT ${fmtLatency(n.latency || 0)} · health ${n.health ?? 100}%`),
    line(`BGP sessions ${establishedSessions().length}/${S.bgp.sessions.length} · prefixes announced ${S.bgp.announced.filter(a => a.status === 'announced').length} · visibility ${visibilityPct().toFixed(1)}%`),
    line(`revenue ${fmtMoney(n.revenue || 0)}/mo · opex ${fmtMoney(n.opex || 0)}/mo · net <span class="${(n.revenue || 0) - (n.opex || 0) >= 0 ? 'ok' : 'err'}">${fmtMoney((n.revenue || 0) - (n.opex || 0))}/mo</span>`),
  ];
}

function hostOrExplain(host) {
  const r = resolve(host, 'A', { cache: false });
  if (!r.ok) return { ok: false, txt: `${host}: Name or service not known (${r.status})` };
  const ip = r.answer[0]?.value;
  return { ok: true, ip, result: r };
}

function pingCmd(args, rest) {
  const host = (args.find(a => !a.startsWith('-') && a !== 'count' && !/^\d+$/.test(a)) || '').replace(/^https?:\/\//, '').split('/')[0];
  if (!host) return [line('<span class="warn">usage: ping [-c count] host</span>')];
  const countArg = args.indexOf('-c');
  const count = countArg >= 0 ? clamp(+args[countArg + 1] || 4, 1, 10) : 4;
  const rr = hostOrExplain(host);
  if (!rr.ok) return [line(`<span class="err">ping: ${esc2(rr.txt)}</span>`)];
  const path = pathFor(host);
  const ip = rr.ip || host;
  const out = [line(`PING ${esc2(host)} (${ip}) 56(84) bytes of data.`)];
  let recv = 0;
  for (let i = 0; i < count; i++) {
    const lost = Math.random() < path.loss * 0.9;
    if (lost) { out.push(line(`<span class="dim">Request timeout for icmp_seq ${i}</span>`)); continue; }
    recv++;
    const t = path.rtt + (Math.random() - 0.5) * path.rtt * 0.04;
    out.push(line(`64 bytes from ${ip}: icmp_seq=${i} ttl=${clamp(64 - path.asPath.length * 2, 32, 64)} time=<span class="${t > 80 ? 'warn' : 'ok'}">${t.toFixed(1)} ms</span>`));
  }
  const lossPct = ((count - recv) / count * 100).toFixed(0);
  out.push(line(''), line(`--- ${esc2(host)} ping statistics ---`));
  out.push(line(`${count} packets transmitted, ${recv} received, ${lossPct}% packet loss, time ${(path.rtt * count + 3).toFixed(0)}ms`));
  if (recv) out.push(line(`rtt min/avg/max/mdev = ${(path.rtt * .95).toFixed(2)}/${path.rtt.toFixed(2)}/${(path.rtt * 1.05).toFixed(2)}/${(path.rtt * .02).toFixed(2)} ms`));
  return out;
}

function traceCmd(args) {
  const host = args.find(a => !a.startsWith('-'));
  if (!host) return [line('<span class="warn">usage: traceroute host</span>')];
  const rr = hostOrExplain(host);
  if (!rr.ok) return [line(`<span class="err">traceroute: unknown host ${esc2(host)}</span>`)];
  const path = pathFor(host);
  const out = [line(`traceroute to ${esc2(host)} (${rr.ip}), 30 hops max, 60 byte packets`)];
  for (const h of path.hops) {
    out.push(line(` ${lpad(h.hop, 2)}  ${pad(h.city || 'backbone', 16)} ${pad(h.ip, 16)} ${lpad(h.ms.toFixed(2), 8)} ms  <span class="dim">AS${h.asn} ${esc2(h.name || '')}</span>`));
  }
  if (path.loss > 0.05) out.push(line(`<span class="warn">* ${(path.loss * 100).toFixed(0)}% loss across path — check link utilisation</span>`));
  return out;
}

function mtrCmd(args) {
  const host = args.find(a => !a.startsWith('-'));
  if (!host) return [line('<span class="warn">usage: mtr host</span>')];
  const path = pathFor(host);
  const out = [line('HOST                                        Loss%   Snt   Last   Avg  Best  Wrst StDev')];
  for (const h of path.hops) {
    const l = (Math.random() * path.loss * 100).toFixed(1);
    out.push(line(`${pad((h.city || 'backbone') + ' (' + h.ip + ')', 42)} ${lpad(l, 5)}   100  ${lpad(h.ms.toFixed(1), 5)} ${lpad(h.ms.toFixed(1), 5)} ${lpad((h.ms * .94).toFixed(1), 5)} ${lpad((h.ms * 1.08).toFixed(1), 5)} ${lpad((h.ms * .03).toFixed(1), 5)}`));
  }
  return out;
}

function digCmd(args) {
  const opts = new Set(args.filter(a => a.startsWith('+')).map(a => a.slice(1)));
  const clean = args.filter(a => !a.startsWith('+') && !a.startsWith('@'));
  const server = (args.find(a => a.startsWith('@')) || '').slice(1);
  const name = clean[0];
  const type = (clean[1] || 'A').toUpperCase();
  if (!name) return [line('<span class="warn">usage: dig [@resolver] name [type] [+trace] [+short]</span>')];
  const r = resolve(name, type, { cache: !opts.has('nocache') });
  if (opts.has('short')) return r.answer.map(a => line(esc2(a.value)));
  const out = [line(''), line(`; <<>> DiG 9.18 <<>> ${esc2(name)} ${type}${server ? ' @' + esc2(server) : ''} <<>>`), line(';; global options: +cmd')];
  out.push(line(`;; ->>HEADER<<- opcode: QUERY, status: <span class="${r.ok ? 'ok' : 'warn'}">${r.status}</span>, id: ${Math.floor(Math.random() * 65535)}`));
  out.push(line(';; flags: qr rd ra; QUERY: 1, ANSWER: ' + r.answer.length + ', AUTHORITY: 0, ADDITIONAL: 0'));
  out.push(line(''), line(';; QUESTION SECTION:'), line(`;${pad(esc2(name) + '.', 32)} IN  ${type}`));
  if (r.answer.length) {
    out.push(line(''), line(';; ANSWER SECTION:'));
    for (const a of r.answer) out.push(line(`${pad(esc2(a.name) + '.', 32)} ${lpad(a.ttl, 6)} IN ${type} ${esc2(a.value)}`));
  }
  out.push(line(''), line(`;; Query time: ${r.latency || 1} msec`));
  out.push(line(`;; SERVER: ${server || '10.0.0.53'}(#53) (UDP)`));
  out.push(line(`;; WHEN: ${fmtDate(S.clock.t)} ${fmtTime(S.clock.t)} UTC`));
  out.push(line(`;; MSG SIZE  rcvd: ${40 + r.answer.length * 24}`));
  out.push(line(''));
  out.push(line(`<span class="dim">DNSSEC: <span class="${r.dnssec === 'secure' ? 'ok' : r.dnssec === 'bogus' ? 'err' : 'warn'}">${r.dnssec}</span>${r.cached ? ' · served from cache' : ''}</span>`));
  if (opts.has('trace')) {
    out.push(line(''), line('<span class="h">;; TRACE</span>'));
    for (const st of r.steps) out.push(line(`<span class="dim">${st.from} → ${st.to} (${st.ms}ms)</span> ${esc2(st.msg)}`));
  }
  return out;
}

function nslookupCmd(args) {
  const host = args.find(a => !a.startsWith('-'));
  if (!host) return [line('<span class="warn">usage: nslookup host</span>')];
  const r = resolve(host, 'A', { cache: false });
  const out = [line(`Server:         10.0.0.53`), line(`Address:        10.0.0.53#53`), line('')];
  if (!r.ok) { out.push(line(`** server can't find ${esc2(host)}: ${r.status}`)); return out; }
  for (const a of r.answer) out.push(line(`Name:   ${esc2(a.name)}`), line(`Address: ${esc2(a.value)}`));
  if (r.dnssec !== '-') out.push(line(`<span class="dim">DNSSEC: ${r.dnssec}</span>`));
  return out;
}

function curlCmd(args) {
  const head = args.includes('-I') || args.includes('--head');
  const url = args.find(a => /^https?:\/\//.test(a)) || args.find(a => !a.startsWith('-'));
  if (!url) return [line('<span class="warn">usage: curl -I https://host/</span>')];
  const secure = url.startsWith('https://');
  const host = url.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  const svc = S.services.find(x => x.domain && (x.domain === host || host.endsWith('.' + x.domain)));
  const out = [];
  if (svc) {
    if (svc.status !== 'active' || svc.served < 0.08) {
      out.push(line('<span class="err">curl: (7) Failed to connect — no route to host</span>'));
      return out;
    }
    if (secure && svc.tlsBroken) {
      out.push(line('<span class="err">curl: (60) SSL certificate problem: certificate has expired</span>'));
      return out;
    }
    out.push(line(`HTTP/${svc.features.includes('http3') ? '3' : '2'} 200`));
    if (head) {
      out.push(line('server: edge-' + S.sites[0]?.city + ' (Internet Architect)')); 
      out.push(line('content-type: text/html; charset=utf-8'));
      out.push(line('strict-transport-security: max-age=31536000; includeSubDomains'));
      out.push(line('alt-svc: h3=":443"; ma=86400'));
      out.push(line('x-cache: ' + (svc.features.includes('cdn') ? 'HIT' : 'MISS')));
      out.push(line('x-served-by: ' + (S.sites[0]?.city || 'ams') + '-edge'));
      out.push(line('date: ' + new Date(S.clock.t).toUTCString()));
    } else {
      out.push(line(`<!doctype html><html><head><title>${esc2(svc.name)}</title></head>`));
      out.push(line(`<body><h1>${esc2(svc.name)}</h1><p>This service is operated by ${esc2(S.org.name)}.</p></body></html>`));
    }
    return out;
  }
  out.push(line(`HTTP/2 200`), line('content-type: text/html; charset=UTF-8'), line('strict-transport-security: max-age=31536000'), line('alt-svc: h3=":443"; ma=86400'));
  if (!head) out.push(line('<!doctype html><html><head><title>' + esc2(host) + '</title></head><body>…</body></html>'));
  return out;
}

function whoisCmd(args) {
  const q = (args[0] || '').replace(/^AS/i, '');
  if (!q) return [line('<span class="warn">usage: whois &lt;ASN|domain|IP&gt;</span>')];
  if (/^\d+$/.test(q)) {
    const n = W.byAsn.get(+q);
    if (!n) return [line(`<span class="dim">No entries found for AS${q}</span>`)];
    return [
      line('% IANA WHOIS server'), line(''),
      line(`as-block:       AS${Math.floor(n.asn / 1000) * 1000} - AS${Math.floor(n.asn / 1000) * 1000 + 999}`),
      line(`aut-num:        AS${n.asn}`), line(`as-name:        ${n.name}`), line(`descr:          ${n.tier === 1 ? 'Global transit provider' : n.kind === 'cdn' ? 'Content delivery network' : n.kind === 'cloud' ? 'Cloud infrastructure' : 'Network operator'}`),
      line(`country:        ${n.country}`), line(`org-name:       ${n.name}`), line(`member-of:      ${n.ix.map(id => 'IX-' + id.toUpperCase()).join(' ')}`),
      line(`prefixes:       ${n.prefixes}`), line(`abuse-mailbox:  abuse@${n.name.toLowerCase().replace(/[^a-z]/g, '')}.net`),
      line(''), line(`<span class="dim">route objects: ${Math.max(1, Math.round(n.prefixes / 3))} · RPKI ROAs: ${Math.max(0, Math.round(n.prefixes * 0.61))}</span>`),
    ];
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(q)) {
    return [line(`inetnum:        ${q}/24`), line(`netname:        ${S.org.name.toUpperCase().replace(/\s/g, '-')}-EDGE`), line(`descr:          ${S.org.name} infrastructure`), line(`country:        ${CITY[S.sites[0]?.city]?.country || 'NL'}`), line(`admin-c:        ${S.org.name.replace(/\s/g, '')}-NOC`), line('status:         ASSIGNED PA'), line(''), line(`<span class="dim">ROA: ${S.allocations.find(a => a.roa) ? 'valid' : 'not found'} · delegated to authoritative DNS</span>`)];
  }
  const r = resolve(q, 'A', { cache: false });
  const dom = S.domains.find(d => d.name === q);
  const tld = q.split('.').pop();
  const out = [line(`Domain Name: ${q.toUpperCase()}`), line(`Registry Domain ID: ${Math.random().toString(36).slice(2, 14).toUpperCase()}-${tld.toUpperCase()}`),
    line(`Registrar: ${dom ? dom.registrar : 'Third-party registrar'}`), line(`Registry: ${tld.toUpperCase()} TLD`),
    line(`Creation Date: ${dom ? fmtDate(dom.created) : '2003-04-12'}`), line(`Registry Expiry: ${dom ? fmtDate(dom.expires) : '2027-04-12'}`),
    line(`Domain Status: ${dom ? (dom.status === 'active' ? 'clientTransferProhibited https://icann.org/epp#clientTransferProhibited' : dom.status) : 'clientTransferProhibited'}`),
    line(`DNSSEC: ${dom ? (dom.dnssec ? 'signedDelegation' : 'unsigned') : 'signedDelegation'}`), line(''),
    line(`Name Server: ${dom ? dom.zone.records.filter(x => x.type === 'NS').map(x => x.value).join(' / ') : 'NS1.EXAMPLE.NET'}`),
    line(''), line(`<span class="dim">Resolution: ${r.status}${r.answer.length ? ' · ' + r.answer[0].value : ''} · DNSSEC ${r.dnssec}</span>`)];
  return out;
}

function showCmd(args) {
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'ip' || sub === 'bgp' || sub === 'route') return showBgp(args.slice(1));
  if (sub === 'interfaces' || sub === 'int') return showInterfaces();
  if (sub === 'version') return [line('Internet Architect NOC OS 4.2.0 (build 2026.1)'), line('Model: ' + (S.sites[0]?.name || 'edge') + ' · AS' + (S.asn?.number || 'none')), line('Kernel: 6.12.4-hardened · FRR 9.1 · BIRD 2.15 edge')];
  if (sub === 'dns') return showDns();
  if (sub === 'running-config' || sub === 'run' || sub === 'config') return showRun();
  if (sub === 'sites') return S.sites.map(s => line(`${pad(s.name, 22)} ${pad(s.status, 9)} ${s.racks}U · ${s.powerKw}kW · ${fmtMoney(s.rent)}/mo`));
  if (sub === 'services') return S.services.map(x => line(`${pad(x.name, 18)} ${pad(SERVICE_TYPES[x.type].name, 16)} ${fmtNum(x.customers)} ${SERVICE_TYPES[x.type].unit} · ${fmtMoney(x.revenueRate || 0)}/mo`));
  if (sub === 'events' || sub === 'incidents') return S.events.filter(e => e.status === 'active').map(e => line(`<span class="${e.severity === 'crit' ? 'err' : 'warn'}">[${e.severity.toUpperCase()}]</span> ${esc2(e.title)} <span class="dim">· ${fmtDate(e.startedAt)}</span>`));
  return [line('<span class="warn">% show [ip bgp|interfaces|version|dns|running-config|sites|services|events]</span>')];
}

function showBgp(args) {
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'summary') return showBgpSummary();
  if (sub === 'neighbors' || sub === 'neighbor') return showBgpSummary(true);
  if (sub === 'table' || sub === 'route' || sub === '' & false) return showBgpTable();
  if (/^\d+\.\d+\.\d+\.\d+/.test(sub)) return showBgpPrefix(sub);
  return showBgpTable();
}

function showBgpSummary(verbose = false) {
  const sum = sessionSummary();
  const out = [line('BGP router identifier 10.255.0.1, local AS number ' + (S.asn?.number || '—')), line('RIB entries ' + fmtNum(sum.recv) + ', using ' + (sum.recv * 120 / 1024).toFixed(1) + ' MiB of memory'), line('Peers ' + sum.total + ', using ' + sum.total * 8 + ' KiB'), line('')];
  out.push(line(`${pad('Neighbor', 17)}${pad('V', 3)}${pad('AS', 8)}${pad('MsgRcvd', 9)}${pad('MsgSent', 9)}${pad('Up/Down', 11)}${pad('State', 14)}${pad('PfxRcd', 8)} Type`));
  for (const s of S.bgp.sessions) {
    const up = s.state === 'Established' ? Math.floor(s.uptimeTicks) + 'h' : 'never';
    out.push(line(`${pad(s.remoteIp, 17)}${pad('4', 3)}${pad(s.peerAsn, 8)}${pad(fmtNum(7700 + Math.random() * 5000), 9)}${pad(fmtNum(1200 + Math.random() * 900), 9)}${pad(up, 11)}<span class="${s.state === 'Established' ? 'ok' : 'warn'}">${pad(s.state, 14)}</span>${pad(s.state === 'Established' ? fmtNum(s.prefixesAcc) : '0', 8)} ${s.kind}`));
    if (verbose) {
      out.push(line(`  Description: ${esc2(s.peerName)} · ${s.ixpId ? IXP[s.ixpId]?.name : 'direct'} · LOCAL_PREF ${s.localPref} · AFI ${s.afi}`));
      out.push(line(`  BGP state = ${s.state}, up for ${up} · flaps ${s.flaps} · prefix-limit ${fmtNum(s.importPolicy.maxPrefix)}`));
      out.push(line(''));
    }
  }
  out.push(line(''), line(`<span class="dim">Visibility ${visibilityPct().toFixed(1)}% · health ${bgpHealth()}% · ${S.bgp.announced.filter(a => a.status === 'announced').length} announced prefix(es)</span>`));
  return out;
}

function showBgpTable() {
  const table = decisionTable();
  if (!table.length) return [line('<span class="dim">No BGP sessions established. Configure a neighbor and announce a prefix.</span>'), line('', '<span class="dim">Tip: Addressing → ASN, then Routing → Configure session.</span>')].filter(Boolean);
  const out = [line('BGP table version is ' + (1000 + S.clock.tick % 900), 'local router ID is 10.255.0.1'), line('Status codes: * best, > received, i internal'), line('')];
  out.push(line(`${pad('Network', 20)}${pad('Next Hop', 17)}${pad('Metric', 7)}${pad('LocPrf', 7)}${pad('Weight', 7)}Path`));
  for (const d of table) {
    for (const r of d.routes) {
      const best = r === d.best;
      out.push(line(`${best ? '*' : ' '}${pad(d.prefix, 20)}${pad(r.nextHop, 17)}${pad(r.med, 7)}${pad(r.localPref, 7)}${pad(0, 7)}${r.asPath.join(' ')}`));
    }
  }
  out.push(line(''), line(`<span class="dim">Best path: ${esc2(table[0]?.reason)}</span>`));
  return out;
}

function showBgpPrefix(prefix) {
  const table = decisionTable();
  const d = table.find(x => x.prefix === prefix || prefix.startsWith(x.prefix.split('/')[0]));
  if (!d) return [line(`<span class="dim">% Network not in table</span>`)];
  const out = [line(`BGP routing table entry for ${prefix}`)];
  for (const r of d.routes) {
    out.push(line(''), line(`  ${r === d.best ? '<span class="ok">*</span>' : ' '} ${r.nextHop} from ${r.peerAsn} (${esc2(r.source)})`), line(`    AS path: ${r.asPath.join(' ')} ${r === d.best ? '<span class="ok">>' : ''}`), line(`    Localpref ${r.localPref}, MED ${r.med}, origin IGP, valid, ${r === d.best ? 'best' : 'not best'}`));
  }
  return out;
}

function showInterfaces() {
  const out = [line(`${pad('Interface', 30)}${pad('Status', 12)}${pad('Speed', 10)}${pad('Util', 10)}${pad('Last Flap', 12)}`)];
  for (const l of S.links) {
    const util = (l.utilization || 0) * 100;
    out.push(line(`${pad(esc2(l.name).slice(0, 29), 30)}<span class="${l.status === 'up' ? 'ok' : l.status === 'degraded' ? 'warn' : 'err'}">${pad(l.status.toUpperCase(), 12)}</span>${pad(l.capacity >= 1 ? l.capacity + 'G' : l.capacity * 1000 + 'M', 10)}<span class="${util > 85 ? 'warn' : ''}">${pad(util.toFixed(1) + '%', 10)}</span>${pad('—', 12)}`));
  }
  out.push(line(''), line(`<span class="dim">Total ${S.links.length} circuits · ${fmtBps(S.network?.demand || 0)} of ${fmtBps(S.network?.capacity || 0)} in use</span>`));
  return out;
}

function showDns() {
  const out = [line(`${pad('Zone', 28)}${pad('NS', 4)}${pad('Records', 9)}${pad('DNSSEC', 8)}${pad('Health', 7)}Serial`)];
  for (const d of S.domains) {
    const h = zoneHealth(d);
    out.push(line(`${pad(d.name, 28)}${pad(d.zone.records.filter(r => r.type === 'NS').length, 4)}${pad(d.zone.records.length, 9)}${pad(d.dnssec ? 'signed' : '—', 8)}<span class="${h.score > 85 ? 'ok' : 'warn'}">${pad(h.score + '%', 7)}</span>${d.zone.serial}`));
  }
  if (!S.domains.length) out.push(line('<span class="dim">No zones. Register a domain in DNS → Domains.</span>'));
  return out;
}

function showRun() {
  return [
    line('! Internet Architect edge configuration'), line('hostname ' + S.org.name.toLowerCase().replace(/\s+/g, '-')),
    line('!'), line('interface loopback0'), line(' ip address 10.255.0.1/32'), line('!'),
    ...S.sites.flatMap(s => [line(`interface ${s.id}`), line(` description ${s.name}`), line(` no shutdown`), line('!')]),
    line('router bgp ' + (S.asn?.number || '—')),
    line(' bgp router-id 10.255.0.1'), line(' bgp log-neighbor-changes'),
    ...S.bgp.sessions.map(x => line(` neighbor ${x.remoteIp} remote-as ${x.peerAsn}`)),
    ...S.bgp.sessions.map(x => line(` neighbor ${x.remoteIp} description ${x.peerName}`)),
    ...S.bgp.sessions.map(x => line(` neighbor ${x.remoteIp} maximum-prefix ${x.importPolicy.maxPrefix}`)),
    ...S.bgp.announced.filter(a => a.status === 'announced').map(a => line(` network ${a.prefix}`)),
    line('!'), line('end'),
  ];
}

function ipCmd(args) {
  if (args[0] === 'addr' || args[0] === 'a') {
    const out = [line('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536')];
    for (const s of S.sites) {
      out.push(line(`2: ${s.id}@if1: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 · ${CITY[s.city]?.name}, ${CITY[s.city]?.country}`));
      for (const a of S.allocations.filter(x => x.siteId === s.id || !x.siteId)) {
        out.push(line(`    inet ${a.prefix.split('/')[0]}/${a.bits} scope global ${a.portable ? 'dynamic' : 'dynamic noprefixroute'} ${a.prefix}`));
      }
    }
    return out;
  }
  if (args[0] === 'route' || args[0] === 'r') {
    const out = [line('default via 10.0.0.1 dev uplink proto bgp metric 20')];
    for (const a of S.allocations) out.push(line(`${cidrInfo(a.prefix)?.cidr || a.prefix} dev ${a.siteId || 'uplink'} proto kernel scope link`));
    for (const s of S.bgp.sessions.filter(x => x.state === 'Established').slice(0, 4)) out.push(line(`8.8.8.0/24 via ${s.remoteIp} dev peering proto bgp metric 20`));
    if (!S.allocations.length) out.push(line('<span class="dim">no routes — obtain an allocation</span>'));
    return out;
  }
  return [line('<span class="warn">% ip [addr|route]</span>')];
}

function netstatCmd() {
  const out = [line('Proto Recv-Q Send-Q Local Address           Foreign Address         State')];
  out.push(line('tcp        0      0 0.0.0.0:443             0.0.0.0:*               LISTEN'));
  out.push(line('tcp        0      0 10.255.0.1:179          0.0.0.0:*               LISTEN'));
  out.push(line('tcp        0      0 0.0.0.0:53              0.0.0.0:*               LISTEN'));
  out.push(line('udp        0      0 0.0.0.0:53              0.0.0.0:*'));
  out.push(line('udp        0      0 0.0.0.0:443             0.0.0.0:*'));
  for (const s of S.bgp.sessions.filter(x => x.state === 'Established')) {
    out.push(line(`tcp        0      0 10.255.0.1:179          ${s.remoteIp}:${179 + Math.floor(Math.random() * 20000)}  ESTABLISHED`));
  }
  return out;
}

function rpkiCmd(args) {
  if (args[0] !== 'validate') return [line('<span class="warn">usage: rpki validate &lt;prefix&gt;</span>')];
  const p = args[1] || '';
  if (!/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(p)) return [line('<span class="err">% invalid prefix</span>')];
  const ann = S.bgp.announced.find(a => a.prefix === p);
  const alloc = S.allocations.find(a => a.prefix === p);
  const roa = alloc?.roa;
  const state = S.worldState.hijacks.some(h => h.prefix === p && !h.resolved) ? 'INVALID' : roa ? 'VALID' : 'NOT FOUND';
  return [
    line(`Prefix: ${p}  Origin AS: ${S.asn ? 'AS' + S.asn.number : '—'}`),
    line(`ROA: ${roa ? `AS${roa.asn} maxLength /${roa.maxLength}` : 'none found in RPKI repository'}`),
    line(`Validation: <span class="${state === 'VALID' ? 'ok' : state === 'INVALID' ? 'err' : 'warn'}">${state}</span>`),
    line(`Announced: ${ann ? 'yes · visibility ' + ann.visibility.toFixed(1) + '%' : 'no'}`),
    line(''), line('<span class="dim">Validator: routinator 0.13 · VRP cache age 42s · 531,204 VRPs</span>'),
  ];
}

function tcpdumpCmd(args) {
  const countIdx = args.indexOf('-c');
  const n = countIdx >= 0 ? clamp(+args[countIdx + 1] || 5, 1, 20) : 5;
  const port = (args.find(a => /port$/.test(a)) ? args[args.findIndex(a => /port$/.test(a)) + 1] : null) || '443';
  const out = [line(`tcpdump: verbose output suppressed, use -v for full protocol decode`), line(`listening on any, link-type LINUX_SLL2 (Linux cooked v2), snapshot length 262144 bytes`)];
  const peers = ['8.8.8.8', '1.1.1.1', '142.250.72.14', '104.16.132.229'];
  for (let i = 0; i < n; i++) {
    const t = fmtTime(S.clock.t + i * 1000);
    const src = peers[Math.floor(Math.random() * peers.length)];
    out.push(line(`${t}.${String(Math.floor(Math.random() * 999)).padStart(3, '0')} IP ops.${Math.floor(Math.random() * 65000)} > ${src}.${port}: Flags [P.], seq ${Math.floor(Math.random() * 4e9)}, ack ${Math.floor(Math.random() * 4e9)}, win ${Math.floor(Math.random() * 600 + 60)}, length ${Math.floor(Math.random() * 1200)}`));
  }
  out.push(line(''), line(`${n} packets captured`), line(`${n} packets received by filter`), line(`0 packets dropped by kernel`));
  out.push(line('<span class="dim">Open Protocol Analyzer for decoded headers and hex.</span>'));
  return out;
}

function sshCmd(args) {
  const target = (args[0] || '').split('@').pop();
  if (!target) return [line('<span class="warn">usage: ssh ops@host</span>')];
  const rr = hostOrExplain(target);
  if (!rr.ok) return [line(`<span class="err">ssh: Could not resolve hostname ${esc2(target)}</span>`)];
  return [
    line(`The authenticity of host '${esc2(target)} (${rr.ip})' can't be established.`),
    line(`ED25519 key fingerprint is SHA256:${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}.`),
    line('This key is not known by any other names.'),
    line(`<span class="warn">Host key verification failed.</span>`),
    line('<span class="dim">Use the Router console panel for device configuration.</span>'),
  ];
}

function incidentCmd() {
  if (!S.events.length) return [line('<span class="ok">No active incidents. All monitored objects are within policy.</span>')];
  return S.events.filter(e => e.status === 'active').map(e => line(`<span class="${e.severity === 'crit' ? 'err' : 'warn'}">[${e.severity.toUpperCase()}]</span> ${esc2(e.title)} · <span class="dim">${fmtDate(e.startedAt)} ${fmtTime(e.startedAt)}</span>`));
}

function geoCmd() {
  return [
    line('<span class="h">NETWORK GEOGRAPHY</span>'),
    ...S.sites.map(s => line(`${pad(s.name, 26)} ${pad(CITY[s.city]?.name || '', 14)} ${CITY[s.city]?.region} · ${s.lat.toFixed(2)}, ${s.lon.toFixed(2)} · ${s.status}`)),
    line(''), line('<span class="dim">Submarine systems available: ' + W.cables.slice(0, 8).map(c => c.name).join(', ') + '…</span>'),
  ];
}

function speedCmd(args) {
  const v = args[0];
  if (v === 'pause' || v === '0') { S.clock.paused = true; return [line('<span class="dim">time paused</span>')]; }
  const n = clamp(parseInt(v) || 1, 1, 8);
  S.clock.paused = false;
  S.clock.speed = n;
  return [line(`<span class="dim">simulation speed set to ${n}× (${n} game-hour${n > 1 ? 's' : ''} per tick)</span>`)];
}

function buyCmd(args) {
  return [line('<span class="warn">Procurement is handled in the operations console so hardware compatibility and rack capacity can be verified.</span>'), line('<span class="dim">Open Infrastructure → Hardware, or Market for transit and contracts.</span>')];
}

/* ---------------- configuration mode ---------------- */
function configCommand(cmd, parts, rest, out) {
  if (cmd === 'end' || cmd === 'exit') {
    if (mode === 'bgp' || mode === 'iface') { mode = 'config'; out.push(line('<span class="dim">Exited sub-mode.</span>')); }
    else { mode = 'exec'; out.push(line('<span class="dim">Exited configuration mode.</span>')); }
    return { lines: out, mode };
  }
  if (cmd === 'help' || cmd === '?') {
    out.push(line('<span class="h">CONFIG COMMANDS</span>'), line('router bgp &lt;asn&gt; · interface &lt;site&gt; · neighbor &lt;ip&gt; remote-as &lt;asn&gt;'), line('neighbor &lt;ip&gt; description &lt;text&gt; · neighbor &lt;ip&gt; shutdown|activate · neighbor &lt;ip&gt; maximum-prefix &lt;n&gt;'), line('network &lt;prefix&gt; · no network &lt;prefix&gt; · write memory · end'));
    return { lines: out, mode };
  }
  if (cmd === 'write' || cmd === 'wr') {
    const res = saveGame(true);
    out.push(line(res ? '<span class="ok">Building configuration... [OK] Saved.</span>' : '<span class="err">NVRAM write failed.</span>'));
    return { lines: out, mode };
  }
  if (cmd === 'commit') {
    out.push(line('<span class="ok">Commit complete. Candidate configuration is now active.</span>'));
    return { lines: out, mode };
  }
  if (cmd === 'router' && parts[1] === 'bgp') {
    const n = parseInt(parts[2]);
    if (!S.asn) out.push(line('<span class="err">% BGP is not provisioned — obtain an ASN first.</span>'));
    else if (n !== S.asn.number) out.push(line(`<span class="warn">% local AS is ${S.asn.number}; configure “router bgp ${S.asn.number}”.</span>`));
    else { mode = 'bgp'; out.push(line(`<span class="dim">Entering router configuration for AS${n}.</span>`)); }
    return { lines: out, mode };
  }
  if (cmd === 'interface') {
    const target = rest;
    const s = S.sites.find(x => x.id === target || x.name.toLowerCase() === target.toLowerCase() || x.city === target);
    if (!s) out.push(line(`<span class="err">% interface ${esc2(target)} not found</span>`));
    else { mode = 'iface'; cfgSite = s.id; out.push(line(`<span class="dim">Configuring ${s.name}.</span>`)); }
    return { lines: out, mode };
  }
  if (mode === 'bgp' && cmd === 'neighbor') {
    const ip = parts[1];
    const key = (parts[2] || '').toLowerCase();
    const val = parts.slice(3).join(' ');
    const ses = S.bgp.sessions.find(x => x.remoteIp === ip || x.localIp === ip);
    if (!ses) {
      if (key === 'remote-as') {
        const asn = parseInt(val);
        if (!asn) { out.push(line('<span class="err">% invalid ASN</span>')); return { lines: out, mode }; }
        const peer = W.byAsn.get(asn);
        if (!peer) { out.push(line(`<span class="err">% AS${asn} not present in the global table</span>`)); return { lines: out, mode }; }
        const targetSite = S.sites.find(x => S.devices.some(d => d.siteId === x.id && d.cat === 'router' && d.status === 'online'));
        const viaIxp = S.ixp.find(x => x.status === 'active');
        const kind = viaIxp && peer.tier <= 2 ? 'peer' : 'transit';
        const res = addBgpSession({ peerAsn: asn, kind, ixpId: viaIxp?.ixpId || null, siteId: targetSite?.id || S.sites[0].id });
        out.push(line(res.ok ? `<span class="ok">% Neighbor AS${asn} configured (${kind}); state negotiation started.</span>` : `<span class="err">% ${esc2(res.err)}</span>`));
      } else out.push(line(`<span class="err">% neighbor ${esc2(ip)} not found; add with “neighbor ${esc2(ip)} remote-as &lt;asn&gt;”</span>`));
      return { lines: out, mode };
    }
    if (key === 'shutdown') { shutdownSession(ses.id); out.push(line(`<span class="warn">% ${ses.peerName} administratively shut down.</span>`)); }
    else if (key === 'activate' || (key === 'no' && parts[3] === 'shutdown')) { resetSession(ses.id); out.push(line(`<span class="ok">% ${ses.peerName} activated.</span>`)); }
    else if (key === 'description') { ses.peerName = val || ses.peerName; out.push(line('<span class="ok">% description updated.</span>')); }
    else if (key === 'maximum-prefix') { ses.importPolicy.maxPrefix = parseInt(val) || 500000; out.push(line(`<span class="ok">% maximum-prefix set to ${ses.importPolicy.maxPrefix}.</span>`)); }
    else if (key === 'remote-as') { ses.peerAsn = parseInt(val) || ses.peerAsn; out.push(line('<span class="warn">% changing remote-as requires a session reset.</span>')); }
    else out.push(line(`<span class="warn">% unsupported neighbor attribute “${esc2(key)}”</span>`));
    return { lines: out, mode };
  }
  if (mode === 'bgp' && cmd === 'network') {
    const p = parts[1];
    const alloc = S.allocations.find(a => a.prefix === p);
    if (!alloc) out.push(line(`<span class="err">% ${esc2(p)} is not allocated to this AS</span>`));
    else {
      const res = announcePrefix(alloc.id);
      out.push(line(res.ok ? `<span class="ok">% Network ${p} announced.</span>` : `<span class="err">% ${esc2(res.err)}</span>`));
    }
    return { lines: out, mode };
  }
  if (mode === 'bgp' && cmd === 'no' && parts[1] === 'network') {
    out.push(line('<span class="dim">% withdraw via Routing → Announcements (policy history is retained)</span>'));
    return { lines: out, mode };
  }
  if (cmd === 'hostname') { out.push(line('<span class="dim">% hostname is managed by the organization profile.</span>')); return { lines: out, mode }; }
  out.push(line(`<span class="err">% Invalid input detected at '^' marker.</span>`));
  return { lines: out, mode };
}
