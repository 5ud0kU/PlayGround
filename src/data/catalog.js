/* Hardware, commercial products, institutions, standards and scenario catalogs. */

export const HARDWARE = {
  'mk-ccr2216': {
    name:'MikroTik CCR2216-1G-12XS-2XQ', cat:'router', role:'Edge / core router', price:2995, power:150, ru:1,
    capacity:100, ports:'12×25G + 2×100G', routes:'4.2M IPv4 / 1.8M IPv6', asic:'Marvell Prestera', desc:'Cost-effective BGP edge router. 100G capable, modest FIB scale.',
  },
  'cisco-4331': {
    name:'Cisco ISR 4331', cat:'router', role:'Branch router', price:4200, power:65, ru:1,
    capacity:1, ports:'2×1G + 2×SFP', routes:'1.2M routes', asic:'Cisco IOS XE', desc:'Small branch router. Good for customer edge and lab work.',
  },
  'juniper-mx204': {
    name:'Juniper MX204', cat:'router', role:'Carrier edge router', price:34000, power:380, ru:2,
    capacity:400, ports:'4×100G + 8×10G', routes:'20M IPv4 / 8M IPv6', asic:'Juniper Trio', desc:'Metro/carrier edge workhorse with deep MPLS and BGP feature set.',
  },
  'arista-7280r3': {
    name:'Arista 7280R3-32', cat:'router', role:'Core / peering router', price:54000, power:800, ru:2,
    capacity:6400, ports:'32×100G / 400G', routes:'48M routes (Deep Buffer)', asic:'Broadcom Jericho2', desc:'Dense peering router for IXP fabrics and backbone cores.',
  },
  'cisco-9901': {
    name:'Cisco ASR 9901', cat:'router', role:'Service provider edge', price:68000, power:600, ru:3,
    capacity:800, ports:'8×100G', routes:'32M routes', asic:'Cisco Silicon One', desc:'SP edge with MPLS, SR, and full-table BGP scale.',
  },
  'nokia-7750': {
    name:'Nokia 7750 SR-1', cat:'router', role:'Core router', price:96000, power:900, ru:3,
    capacity:1200, ports:'12×100G / 2×400G', routes:'64M routes', asic:'FP4', desc:'Tier-1 backbone router. High availability, deep MPLS/SR support.',
  },
  'arista-7050': {
    name:'Arista 7050SX3-48YC8', cat:'switch', role:'Top-of-rack switch', price:11500, power:300, ru:1,
    capacity:2000, ports:'48×25G + 8×100G', routes:'L2/L3 128K', asic:'Broadcom Trident3', desc:'48-port 25G ToR with 8×100G uplinks.',
  },
  'juniper-qfx5120': {
    name:'Juniper QFX5120-48Y', cat:'switch', role:'Data center leaf', price:13000, power:350, ru:1,
    capacity:2000, ports:'48×25G + 8×100G', routes:'L2/L3 EVPN-VXLAN', asic:'Broadcom Trident3', desc:'EVPN-VXLAN leaf for data center fabrics.',
  },
  'nexus-93180': {
    name:'Cisco Nexus 93180YC-FX', cat:'switch', role:'DC leaf switch', price:16000, power:400, ru:1,
    capacity:3600, ports:'48×25G + 6×100G', routes:'L2/L3 ACI', asic:'Broadcom Trident3', desc:'High-density 25G leaf with ACI/VXLAN support.',
  },
  'mikrotik-crs': {
    name:'MikroTik CRS518-16XS', cat:'switch', role:'Lab / access switch', price:1095, power:90, ru:1,
    capacity:800, ports:'16×25G + 2×100G', routes:'L2/L3 basic', asic:'Marvell', desc:'Low-cost 25G switch for lab and small sites.',
  },
  'dell-r660': {
    name:'Dell PowerEdge R660', cat:'server', role:'1U compute node', price:7200, power:350, ru:1,
    capacity:25, ports:'2×25G', hardware:'2×Xeon 4410Y · 128GB · NVMe', desc:'General-purpose 1U server for web, DNS and control plane.',
  },
  'dell-r760': {
    name:'Dell PowerEdge R760', cat:'server', role:'2U compute node', price:9800, power:450, ru:2,
    capacity:50, ports:'2×25G', hardware:'2×Xeon 6430 · 512GB · 8×NVMe', desc:'Dense compute node for virtualisation and cloud instances.',
  },
  'hpe-dl380': {
    name:'HPE ProLiant DL380 Gen11', cat:'server', role:'2U compute node', price:11200, power:500, ru:2,
    capacity:50, ports:'2×25G', hardware:'2×Xeon 6438Y · 768GB', desc:'Enterprise compute with redundant power and iLO.',
  },
  'supermicro-2u': {
    name:'Supermicro AS-2015HS-TNR', cat:'server', role:'GPU / streaming node', price:14500, power:650, ru:2,
    capacity:100, ports:'2×100G', hardware:'2×EPYC 9654 · 1TB · 4×GPU', desc:'High-throughput node for streaming and compute workloads.',
  },
  'dns-appliance': {
    name:'Infoblox Trinzic 2210', cat:'dns', role:'Authoritative / recursive DNS', price:22000, power:300, ru:1,
    capacity:40, ports:'4×10G', hardware:'40k QPS · DNSSEC hardware signing', desc:'Hardened DNS appliance. Anycast-capable, signed zones.',
  },
  'scrubber': {
    name:'Radware DefensePro X10', cat:'security', role:'DDoS scrubbing', price:85000, power:900, ru:2,
    capacity:100, ports:'8×100G', hardware:'100 Gbps scrubbing · 8M PPS', desc:'Volumetric and L7 attack mitigation. Required for SLA-grade hosting.',
  },
  'firewall': {
    name:'Palo Alto PA-5450', cat:'security', role:'Next-gen firewall', price:58000, power:700, ru:2,
    capacity:100, ports:'8×100G', hardware:'App-ID · TLS 1.3 inspection', desc:'Stateful firewall, IPS and TLS inspection for edge security.',
  },
  'lb': {
    name:'F5 BIG-IP i5800', cat:'security', role:'Load balancer / ADC', price:42000, power:500, ru:2,
    capacity:80, ports:'8×25G', hardware:'80 Gbps L4 · 40 Gbps L7', desc:'Global server load balancing, TLS offload and health monitoring.',
  },
  'cdn-cache': {
    name:'Edge Cache Node 200G', cat:'storage', role:'CDN cache / streaming', price:18000, power:600, ru:2,
    capacity:200, ports:'2×100G', hardware:'96TB NVMe · 200Gbps', desc:'High-hit-rate cache for CDN and video delivery.',
  },
  'dwdm': {
    name:'Ciena 6500 ROADM Terminal', cat:'optical', role:'DWDM line system', price:240000, power:2400, ru:12,
    capacity:9600, ports:'96×100G wavelengths', hardware:'9.6T per fiber pair', desc:'Long-haul optical terminal. Unlocks owned fiber routes.',
  },
  'olt': {
    name:'Nokia 7360 ISAM FX-8', cat:'access', role:'GPON / XGS-PON OLT', price:60000, power:500, ru:4,
    capacity:100, ports:'8 PON ports · 8k subscribers', hardware:'XGS-PON 10G', desc:'Access platform to serve fibre broadband subscribers.',
  },
  '5g-core': {
    name:'Open5GS 5G SA Core', cat:'access', role:'Mobile core', price:30000, power:500, ru:2,
    capacity:20, ports:'N2/N3/N6 · 100k subs', hardware:'AMF/SMF/UPF · SA', desc:'Standalone 5G core for mobile and fixed-wireless service.',
  },
  'wifi-ap': {
    name:'Cisco Catalyst 9136 AP', cat:'access', role:'Wi-Fi 6E access point', price:1200, power:30, ru:0,
    capacity:2, ports:'2.5G mGig', hardware:'Wi-Fi 6E tri-band', desc:'Access point for venues and enterprise Wi-Fi contracts.',
  },
};

export const HARDWARE_CATS = [
  { id:'router', name:'Routers' }, { id:'switch', name:'Switches' }, { id:'server', name:'Servers' },
  { id:'dns', name:'DNS Appliances' }, { id:'security', name:'Security' }, { id:'storage', name:'Cache / Storage' },
  { id:'optical', name:'Optical' }, { id:'access', name:'Access / Wireless' },
];

export const SERVICE_TYPES = {
  web: {
    name:'Web Hosting', icon:'globe', unit:'customers', basePrice:4.2, unitBandwidth:0.00008,
    desc:'Shared and managed web hosting. Low margin, steady demand, reputation sensitive.',
    need:['server'], minDevices:1, baseDemand:7200, growth:0.035, churn:0.012,
    features:['tls','http3','cdn','waf'],
  },
  cloud: {
    name:'Cloud Compute', icon:'cpu', unit:'instances', basePrice:17.5, unitBandwidth:0.004,
    desc:'Virtual machines and containers. High value per unit, needs compute capacity.',
    need:['server'], minDevices:1, baseDemand:240, growth:0.055, churn:0.014,
    features:['tls','snapshot','private-net'],
  },
  dns: {
    name:'Managed DNS', icon:'dns', unit:'domains', basePrice:1.6, unitBandwidth:0.00002,
    desc:'Authoritative DNS with DNSSEC. Very high uptime expectations, low bandwidth.',
    need:['dns'], minDevices:1, baseDemand:1300, growth:0.025, churn:0.008,
    features:['dnssec','anycast','doh'],
  },
  cdn: {
    name:'CDN Edge', icon:'zap', unit:'Gbps delivered', basePrice:9.5, unitBandwidth:0.82,
    desc:'Content delivery. Requires caches in multiple regions; egress-heavy economics.',
    need:['storage'], minDevices:1, baseDemand:2.5, growth:0.06, churn:0.02,
    features:['tls','http3','cache'],
  },
  colo: {
    name:'Colocation', icon:'rack', unit:'racks', basePrice:1050, unitBandwidth:0.02,
    desc:'Rack, power and cross-connect for enterprise customers. Stable contracted revenue.',
    need:['site'], minDevices:0, baseDemand:5, growth:0.012, churn:0.006,
    features:['redundant-power','cage','cross-connect'],
  },
  transit: {
    name:'IP Transit', icon:'route', unit:'Mbps sold', basePrice:0.62, unitBandwidth:0.001,
    desc:'Wholesale Internet access for other networks. Needs ASN, BGP and upstream capacity.',
    need:['bgp'], minDevices:0, baseDemand:2400, growth:0.03, churn:0.01,
    features:['bgp','ipv6','rpki'],
  },
  streaming: {
    name:'Streaming Edge', icon:'video', unit:'concurrent streams', basePrice:2.8, unitBandwidth:0.006,
    desc:'Video delivery from edge caches. Demanding on bandwidth and latency.',
    need:['storage'], minDevices:1, baseDemand:900, growth:0.075, churn:0.025,
    features:['tls','http3','cache','low-latency'],
  },
};

export const SERVICE_FEATURES = {
  tls:{ name:'TLS 1.3 / ACME', rep:4, demand:0.08, cost:0.003, desc:'Automated certificates and modern transport.' },
  http3:{ name:'HTTP/3 + QUIC', rep:4, demand:0.12, cost:0.004, desc:'Lower latency for lossy last-mile paths.' },
  cdn:{ name:'Integrated CDN', rep:6, demand:0.18, cost:0.01, desc:'Serve from edge caches, cutting backbone egress.' },
  dnssec:{ name:'DNSSEC signing', rep:5, demand:0.07, cost:0.002, desc:'Signed zones, authenticated answers.' },
  anycast:{ name:'Anycast routing', rep:8, demand:0.15, cost:0.008, desc:'Route users to the nearest healthy PoP.' },
  waf:{ name:'Web application firewall', rep:5, demand:0.1, cost:0.007, desc:'Filter L7 attacks and protect customers.' },
  'private-net':{ name:'Private networking', rep:4, demand:0.09, cost:0.006, desc:'Isolated tenant networks and VPN gateways.' },
  snapshot:{ name:'Backup / snapshots', rep:3, demand:0.06, cost:0.005, desc:'Replicated block storage and restore.' },
  doh:{ name:'DNS-over-HTTPS', rep:5, demand:0.08, cost:0.003, desc:'Encrypted stub resolution.' },
  cache:{ name:'Edge caching', rep:4, demand:0.14, cost:0.005, desc:'Cache hit optimisation across POPs.' },
  'low-latency':{ name:'Low-latency delivery', rep:5, demand:0.1, cost:0.01, desc:'Prioritised queues and regional affinity.' },
  'redundant-power':{ name:'N+1 power', rep:6, demand:0.05, cost:0.02, desc:'Redundant feeds, UPS and generators.' },
  cage:{ name:'Private cage', rep:4, demand:0.04, cost:0.01, desc:'Dedicated secure cage space.' },
  'cross-connect':{ name:'Cross-connects', rep:3, demand:0.03, cost:0.002, desc:'Physical interconnection to other tenants.' },
  bgp:{ name:'BGP multi-homing', rep:5, demand:0.05, cost:0.004, desc:'Redundant upstream paths and communities.' },
  ipv6:{ name:'IPv6 dual-stack', rep:4, demand:0.06, cost:0.001, desc:'Native IPv6 and IPv4 parity.' },
  rpki:{ name:'RPKI ROV', rep:7, demand:0.04, cost:0.002, desc:'Origin validation of customer and peer routes.' },
};

export const INSTITUTIONS = {
  w3c: {
    name:'W3C', full:'World Wide Web Consortium', role:'Web standards', fee:7500,
    desc:'HTML, CSS, WCAG accessibility, browser APIs. Membership improves web-service quality and enterprise trust.',
    domain:'Standards & Web',
  },
  isoc: {
    name:'Internet Society', full:'Internet Society', role:'Internet advocacy', fee:2400,
    desc:'Open Internet advocacy, community networks and policy. Funding raises reputation and unlocks grant opportunities.',
    domain:'Policy & Advocacy',
  },
  ietf: {
    name:'IETF', full:'Internet Engineering Task Force', role:'Protocol standards', fee:5000,
    desc:'Open standards development. Supporters gain early drafts, working-group access and protocol implementation bonuses.',
    domain:'Engineering',
  },
  icann: {
    name:'ICANN', full:'Internet Corporation for Assigned Names and Numbers', role:'Names & policy', fee:0,
    desc:'Coordinates the DNS root, gTLD policy and dispute resolution. Accreditation enables registrar operations.',
    domain:'Names & Numbers',
  },
  iana: {
    name:'IANA', full:'Internet Assigned Numbers Authority', role:'Global registries', fee:0,
    desc:'Maintains protocol parameter registries and the global IP pool. Operated by PTI under ICANN oversight.',
    domain:'Registries',
  },
};

export const RIRS = [
  { id:'arin', name:'ARIN', full:'American Registry for Internet Numbers', region:'NA', city:'was', fee:1300, transfer:true, wait:'none' },
  { id:'ripencc', name:'RIPE NCC', full:'Réseaux IP Européens Network Coordination Centre', region:'EU', city:'ams', fee:1550, transfer:true, wait:'none' },
  { id:'apnic', name:'APNIC', full:'Asia Pacific Network Information Centre', region:'APAC', city:'sin', fee:1200, transfer:true, wait:'short' },
  { id:'lacnic', name:'LACNIC', full:'Latin America and Caribbean Network Information Centre', region:'LATAM', city:'sao', fee:900, transfer:true, wait:'short' },
  { id:'afrinic', name:'AFRINIC', full:'African Network Information Centre', region:'MEA', city:'jnb', fee:750, transfer:false, wait:'long' },
];
export const RIR = Object.fromEntries(RIRS.map(r => [r.id, r]));

export const TLDS = [
  { tld:'com', registry:'Verisign', price:10.5, dnssec:true },
  { tld:'net', registry:'Verisign', price:11.5, dnssec:true },
  { tld:'org', registry:'Public Interest Registry', price:12.0, dnssec:true },
  { tld:'io',  registry:'Identity Digital', price:34.0, dnssec:true },
  { tld:'dev', registry:'Google Registry', price:13.0, dnssec:true },
  { tld:'cloud', registry:'Aruba Registry', price:18.0, dnssec:true },
  { tld:'network', registry:'Identity Digital', price:24.0, dnssec:true },
  { tld:'systems', registry:'Identity Digital', price:23.0, dnssec:true },
  { tld:'xyz', registry:'XYZ.COM', price:8.0, dnssec:true },
];
export const TLD = Object.fromEntries(TLDS.map(t => [t.tld, t]));

export const RFCS = [
  { num:791,  title:'Internet Protocol', year:1981, status:'INTERNET STANDARD', area:'Internet Layer', tag:'IPv4', summary:'Defines IPv4: addressing, fragmentation, TTL, header checksum and the datagram model.', feature:null },
  { num:792,  title:'Internet Control Message Protocol', year:1981, status:'INTERNET STANDARD', area:'Internet Layer', tag:'ICMP', summary:'Error and diagnostic messages carried inside IP: destination unreachable, time exceeded, echo.', feature:'icmp' },
  { num:793,  title:'Transmission Control Protocol', year:1981, status:'INTERNET STANDARD', area:'Transport', tag:'TCP', summary:'Reliable, ordered byte streams with congestion control, retransmission and flow control.' },
  { num:1034, title:'Domain Names — Concepts and Facilities', year:1987, status:'INTERNET STANDARD', area:'Names', tag:'DNS', summary:'The DNS namespace, delegation model, zone data and resolver behaviour.' },
  { num:1035, title:'Domain Names — Implementation and Specification', year:1987, status:'INTERNET STANDARD', area:'Names', tag:'DNS', summary:'DNS wire format, query/response, RR types, zone transfers and the SOA/NS records.', feature:'dns' },
  { num:2131, title:'Dynamic Host Configuration Protocol', year:1997, status:'DRAFT STANDARD', area:'Applications', tag:'DHCP', summary:'Automatic address assignment, lease lifetimes, relay agents and options.', feature:'dhcp' },
  { num:1918, title:'Address Allocation for Private Internets', year:1996, status:'BEST CURRENT PRACTICE', area:'Operations', tag:'RFC1918', summary:'Defines 10/8, 172.16/12 and 192.168/16 private address space for NAT domains.' },
  { num:4271, title:'A Border Gateway Protocol 4 (BGP-4)', year:2006, status:'INTERNET STANDARD', area:'Routing', tag:'BGP', summary:'Path-vector inter-domain routing: OPEN/KEEPALIVE/UPDATE, AS_PATH, NEXT_HOP and decision process.', feature:'bgp' },
  { num:8200, title:'Internet Protocol, Version 6 (IPv6) Specification', year:2017, status:'INTERNET STANDARD', area:'Internet Layer', tag:'IPv6', summary:'128-bit addressing, extension headers, SLAAC and the simplified fixed header.', feature:'ipv6' },
  { num:8201, title:'Path MTU Discovery for IPv6', year:2017, status:'INTERNET STANDARD', area:'Internet Layer', tag:'PMTUD', summary:'ICMPv6 Packet Too Big driven path MTU discovery for IPv6 routers.' },
  { num:8446, title:'The Transport Layer Security (TLS) Protocol Version 1.3', year:2018, status:'PROPOSED STANDARD', area:'Security', tag:'TLS 1.3', summary:'1-RTT and 0-RTT handshakes, AEAD-only ciphers, forward secrecy and certificate authentication.', feature:'tls' },
  { num:9000, title:'QUIC: A UDP-Based Multiplexed and Secure Transport', year:2021, status:'INTERNET STANDARD', area:'Transport', tag:'QUIC', summary:'Encrypted multiplexed streams over UDP with integrated TLS 1.3 and connection migration.', feature:'http3' },
  { num:9114, title:'HTTP/3', year:2022, status:'PROPOSED STANDARD', area:'Applications', tag:'HTTP/3', summary:'HTTP semantics over QUIC, QPACK header compression and stream multiplexing.', feature:'http3' },
  { num:6480, title:'Use of the Resource Public Key Infrastructure to Secure BGP', year:2012, status:'PROPOSED STANDARD', area:'Security', tag:'RPKI', summary:'Route Origin Authorizations and validation of announcements against certified address space.', feature:'rpki' },
  { num:7454, title:'BGP Operations and Security', year:2015, status:'BEST CURRENT PRACTICE', area:'Operations', tag:'BGP-ops', summary:'Prefix filters, maximum-prefix, bogon filters, RPKI ROV and peer locking for production BGP.' },
  { num:4033, title:'DNS Security Introduction and Requirements', year:2005, status:'PROPOSED STANDARD', area:'Security', tag:'DNSSEC', summary:'Authenticated denial of existence and data origin authentication for DNS.', feature:'dnssec' },
  { num:7858, title:'Specification for DNS over Transport Layer Security', year:2016, status:'PROPOSED STANDARD', area:'Security', tag:'DoT', summary:'DNS over TLS on port 853, protecting stub-to-resolver queries.', feature:'doh' },
  { num:9293, title:'Transmission Control Protocol (TCP) Specification', year:2022, status:'INTERNET STANDARD', area:'Transport', tag:'TCP', summary:'Consolidates TCP with modern congestion control, timestamps, and window scaling.' },
  { num:9293, title:'TCP (consolidated)', year:2022, status:'INTERNET STANDARD', area:'Transport', tag:'TCP', summary:'Obsoletes RFC 793 and integrates all TCP extensions into one specification.' },
  { num:9110, title:'HTTP Semantics', year:2022, status:'INTERNET STANDARD', area:'Applications', tag:'HTTP', summary:'Methods, status codes, fields, caching and the semantics shared by HTTP/1.1–3.', feature:'http' },
  { num:1034, title:'DNS concepts', year:1987, status:'INTERNET STANDARD', area:'Names', tag:'DNS', summary:'Delegation, zones and the resolution algorithm.' },
];

export const CONTRACT_CUSTOMERS = [
  ['Meridian Bank','Financial services'],['Northwind Logistics','Logistics'],['Helio Health','Healthcare'],
  ['Orbital Media','Media & streaming'],['Cobalt Retail','Retail'],['Aster University','Education'],
  ['Lumen Analytics','Data & AI'],['Kestrel Airlines','Travel'],['Vantage Insurance','Insurance'],
  ['Blue Harbor Games','Gaming'],['Solara Energy','Energy'],['Civic Transit Authority','Public sector'],
  ['Nimbus Software','SaaS'],['Terra Foods','Consumer goods'],['Orion Defense Systems','Defense'],
  ['Pulse Streaming','Media & streaming'],['Vertex Robotics','Manufacturing'],['Lattice Capital','Finance'],
  ['Copperline Telecom','Telecommunications'],['Aurora Broadcast','Broadcast'],['Sable Security','Cybersecurity'],
  ['Continental Freight','Logistics'],['Evergreen Cloud','SaaS'],['Atlas Payments','Fintech'],
];

export const EVENT_TEMPLATES = [
  { cat:'fiber', sev:'warn', title:'Fiber cut on metro span', tech:'OTDR confirms a high-loss event. Backhoe strike suspected on the {link} span. Protect path available via {alt}.' },
  { cat:'subsea', sev:'crit', title:'Submarine cable fault', tech:'Power feed failure on {cable}. Cable ship mobilisation ETA 5–12 days. Traffic must reroute onto leased capacity.' },
  { cat:'routeleak', sev:'crit', title:'BGP route leak detected', tech:'Peer {peer} announced {count} prefixes learned from upstream. AS_PATH contains unexpected transit. Local-pref and prefix filters are being evaluated.' },
  { cat:'hijack', sev:'crit', title:'BGP origin hijack', tech:'Prefix {prefix} is being originated by AS{rogue} with a more-specific /24. RPKI origin validation is {rpki}.' },
  { cat:'ddos', sev:'crit', title:'Volumetric DDoS attack', tech:'{gbps} Gbps of UDP reflection traffic targeting {service}. Traffic profile: NTP monlist and DNS amplification. Scrubbing capacity: {scrub}.' },
  { cat:'power', sev:'crit', title:'Utility power loss', tech:'Feeder {feeder} lost. UPS runtime 18 minutes. Diesel generators {genset}.' },
  { cat:'hardware', sev:'warn', title:'Line card failure', tech:'{device} reports a failed forwarding ASIC. Interfaces are down; BGP sessions are flapping.' },
  { cat:'dns', sev:'crit', title:'Authoritative DNS failure', tech:'NS {ns} is returning SERVFAIL. DNSSEC chain validation fails at the parent. Cached answers are expiring.' },
  { cat:'congestion', sev:'warn', title:'Backbone congestion', tech:'95th percentile on {link} has exceeded 89% of committed capacity. TCP throughput collapse and bufferbloat reported.' },
  { cat:'tls', sev:'warn', title:'TLS certificate expiry', tech:'Certificate for {domain} expires in 24 hours. ACME renewal failed: DNS-01 challenge could not resolve _acme-challenge.' },
  { cat:'misconfig', sev:'warn', title:'Routing policy misconfiguration', tech:'A new export policy removed {prefix} from announcements to {peer}. Looking-glass shows zero visibility from 3 of 4 upstreams.' },
  { cat:'vuln', sev:'warn', title:'Protocol implementation vulnerability', tech:'CVE-2026-{cve} affects {device} control plane. Crafted BGP UPDATE can cause session reset. Patch available from vendor.' },
  { cat:'ixp', sev:'warn', title:'IXP fabric degradation', tech:'Peering LAN at {ixp} is experiencing CRC errors on member ports. BUM traffic and multicast storms observed.' },
  { cat:'root', sev:'crit', title:'Root server anomaly', tech:'A-root anycast instance is returning lame delegations for {tld}. DNSSEC validation failures spiking globally.' },
];
