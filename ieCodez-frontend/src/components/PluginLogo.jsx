import { useState } from 'react';
import {
    Plug, Code2, Sparkles, Briefcase, Terminal, ShieldCheck, BarChart3,
    Palette, Scale, Megaphone, Headphones, Microscope, Users, DollarSign,
    Database, FileText, Layers, Search
} from 'lucide-react';

const BRAND_DOMAINS = {
    'deepwiki': 'deepwiki.com',
    'linear': 'linear.app',
    'atlassian': 'atlassian.com',
    'sentry': 'sentry.io',
    'stripe': 'stripe.com',
    'cloudflare': 'cloudflare.com',
    'hubspot': 'hubspot.com',
    'noibu': 'noibu.com',
    'slack': 'slack.com',
    'slack-by-salesforce': 'slack.com',
    'apollo': 'apollo.io',
    'common-room': 'commonroom.io',
    'tavily': 'tavily.com',
    'vanta-mcp-plugin': 'vanta.com',
    'zoom-plugin': 'zoom.us',
    'bigdata-com': 'bigdata.com',
    'miro': 'miro.com',
    'planetscale': 'planetscale.com',
    'adspirer-ads-agent': 'adspirer.com',
    'sanity-plugin': 'sanity.io',
    'zoominfo': 'zoominfo.com',
    'mintlify': 'mintlify.com',
    'daloopa': 'daloopa.com',
    'zapier': 'zapier.com',
    'intercom': 'intercom.com',
    'cockroachdb': 'cockroachlabs.com',
    'prisma': 'prisma.io',
    'fastly-agent-toolkit': 'fastly.com',
    'cloudinary': 'cloudinary.com',
    'nimble': 'nimbleway.com',
    'brightdata-plugin': 'brightdata.com',
    'searchfit-seo': 'searchfit.ai',
    'atlan': 'atlan.com',
    'ai-firstify': 'techwolf.ai',
    'product-tracking-skills': 'accoil.com',
    'postiz': 'postiz.com',
    'adobe-for-creativity': 'adobe.com',
    'box': 'box.com',
    'lseg': 'lseg.com',
    'sp-global': 'spglobal.com',
    'carta-cap-table': 'carta.com',
    'carta-crm': 'carta.com',
    'carta-investors': 'carta.com',
    'airtable': 'airtable.com',
    'desktop-commander': 'desktopcommander.app',
    'qodo': 'qodo.ai',
    'qodo-standards': 'qodo.ai',
    'servicenow-sdk': 'servicenow.com',
    'twilio-developer-kit': 'twilio.com',
    'vibe-prospecting': 'vibeprospecting.ai',
    'base44': 'base44.com',
    'wix': 'wix.com',
    'datadog': 'datadoghq.com',
    'airwallex-agentos': 'airwallex.com',
    'langfuse': 'langfuse.com',
    'valtown': 'val.town',
    'learn-with-coursera': 'coursera.org',
    'monday-crm': 'monday.com',
    'monday-com': 'monday.com',
    'lusha': 'lusha.com',
    'auth0': 'auth0.com',
    'buildkite': 'buildkite.com',
    'clickhouse': 'clickhouse.com',
    'datarobot-agent-skills': 'datarobot.com',
    'qdrant-skills': 'qdrant.tech',
    'qt-development-skills': 'qt.io',
    'exa': 'exa.ai',
    'dropbox': 'dropbox.com',
    'pixeltable': 'pixeltable.com',
    'grafana-assistant': 'grafana.com',
    'grafana-cloud-mcp': 'grafana.com',
    'grasp': 'grasp-ai.com',
    'honeycomb': 'honeycomb.io',
    'b12-claude-plugin': 'b12.io',
    'signoz': 'signoz.io',
    'tinyfish': 'tinyfish.ai',
    'carbone-skill': 'carbone.io',
    'stackhawk-api': 'stackhawk.com',
    'stackhawk-hawkscan': 'stackhawk.com',
    'growthbook': 'growthbook.io',
    'browser-use': 'browser-use.com',
    'gitkraken': 'gitkraken.com',
    'synthflow': 'synthflow.ai',
    'unity': 'unity.com',
    'unstructured-foundation': 'unstructured.io',
    'netsuite-ai-companion': 'netsuite.com',
    'netsuite-finance-analyst': 'netsuite.com',
    'blackrock-advisor-center-plugin': 'blackrock.com',
    'informatica-for-claude-platform': 'informatica.com',
    'activecampaign': 'activecampaign.com',
    'hubspot-sales': 'hubspot.com',
    'gc-ai': 'gc.ai',
    'maven-bio': 'mavenbio.com',
    'zocks-advisor': 'zocks.io',
    'intuit-quickbooks': 'quickbooks.intuit.com',
    'leadfeeder': 'leadfeeder.com',
    'chronograph-gp': 'chronograph.pe',
    'chronograph-lp': 'chronograph.pe',
    'incident-io': 'incident.io',
    'wingspan': 'wingspan.com',
    'hostinger': 'hostinger.com',
    'pendo-analytics': 'pendo.io',
    'pendo-guides': 'pendo.io',
    'pendo-orchestrate': 'pendo.io',
    'amazon-selling-partner': 'amazon.com',
    'render': 'render.com',
    'vanguard-advisor-tools': 'vanguard.com',
    'govtribe': 'govtribe.com',
};

const PALETTE = [
    { bg: '#eef2ff', fg: '#4f46e5' },
    { bg: '#ecfdf5', fg: '#059669' },
    { bg: '#fff7ed', fg: '#ea580c' },
    { bg: '#fdf2f8', fg: '#db2777' },
    { bg: '#eff6ff', fg: '#2563eb' },
    { bg: '#fefce8', fg: '#ca8a04' },
    { bg: '#f5f3ff', fg: '#7c3aed' },
];

function hashColor(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
}

function resolveBrandDomain(plugin) {
    const rawId = (plugin?.id || '').toLowerCase();
    if (BRAND_DOMAINS[rawId]) return BRAND_DOMAINS[rawId];
    for (const [key, domain] of Object.entries(BRAND_DOMAINS)) {
        if (rawId.endsWith(`-${key}`)) return domain;
    }

    if (plugin?.homepage) {
        try {
            const host = new URL(plugin.homepage).hostname.replace(/^(www|docs|help|dev|skills|advisors)\./, '');
            if (host && !host.includes('github.com') && !host.includes('goo.gle')) {
                return host;
            }
        } catch {
            // ignore
        }
    }
    return '';
}

export function PluginLogo({ plugin, size = 24 }) {
    const [imgFailed, setImgFailed] = useState(false);
    const rawId = (plugin?.id || '').toLowerCase();
    const slug = rawId.replace(/^mkt-[^-]+-[^-]+-/, '');
    const name = (plugin?.name || '').toLowerCase();

    if (rawId === 'google-drive') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#0066DA" d="M8.4 3.5L2 14.5l3.2 5.5 6.4-11z" />
                <path fill="#00AC47" d="M15.6 3.5H8.4l6.4 11H22z" />
                <path fill="#EA4335" d="M5.2 20h13.6l3.2-5.5H8.4z" />
                <path fill="#FFBA00" d="M8.4 3.5l3.2 5.5L8.4 14.5 5.2 9z" />
            </svg>
        );
    }

    if (rawId === 'gmail') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M2 6.5v11c0 .8.7 1.5 1.5 1.5H6V9.8L2 6.5z" />
                <path fill="#34A853" d="M22 6.5v11c0 .8-.7 1.5-1.5 1.5H18V9.8l4-3.3z" />
                <path fill="#FBBC05" d="M18 9.8V5.5l4-1V6.5z" />
                <path fill="#EA4335" d="M6 9.8l6 4.5 6-4.5V5.5l-6 4.5-6-4.5z" />
                <path fill="#C5221F" d="M2 6.5V5.5l4 1v3.3z" />
            </svg>
        );
    }

    if (rawId === 'google-calendar') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" fill="#FFFFFF" stroke="#4285F4" strokeWidth="2" />
                <path fill="#4285F4" d="M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2H3V6z" />
                <text x="12" y="17" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1967D2">31</text>
            </svg>
        );
    }

    if (rawId === 'google-sheets') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#0F9D58" d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
                <path fill="#87CEAC" d="M15 2l5 5h-5V2z" />
                <path fill="#FFFFFF" d="M7.5 10.5h9v1.8h-9zm0 3.2h9v1.8h-9zm3.8-3.2h1.6v5h-1.6z" />
            </svg>
        );
    }

    if (rawId === 'microsoft-365') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <rect x="2.5" y="2.5" width="9" height="9" fill="#F25022" />
                <rect x="12.5" y="2.5" width="9" height="9" fill="#7FBA00" />
                <rect x="2.5" y="12.5" width="9" height="9" fill="#00A4EF" />
                <rect x="12.5" y="12.5" width="9" height="9" fill="#FFB900" />
            </svg>
        );
    }

    if (rawId === 'canva' || slug === 'canva') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <defs>
                    <linearGradient id="canvaGrad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#00C4CC" />
                        <stop offset="100%" stopColor="#7D2AE8" />
                    </linearGradient>
                </defs>
                <circle cx="12" cy="12" r="10" fill="url(#canvaGrad)" />
                <text x="12" y="15.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#FFFFFF" fontFamily="Georgia, serif">C</text>
            </svg>
        );
    }

    if (rawId === 'notion') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" fill="#FFFFFF" stroke="#191919" strokeWidth="1.8" />
                <text x="12" y="16" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#191919" fontFamily="Georgia, serif">N</text>
            </svg>
        );
    }

    if (rawId === 'github') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#181717" d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.36 6.84 9.71.5.1.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.9 1.56 2.35 1.11 2.92.85.09-.66.35-1.11.64-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.4 9.4 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2z" />
            </svg>
        );
    }

    if (rawId === 'figma' || slug === 'figma') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#F24E1E" d="M8.5 3A3 3 0 0 0 8.5 9H12V3H8.5z" />
                <path fill="#FF7262" d="M12 3v6h3.5a3 3 0 0 0 0-6H12z" />
                <path fill="#A259FF" d="M8.5 9a3 3 0 0 0 0 6H12V9H8.5z" />
                <path fill="#1ABCFE" d="M15.5 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
                <path fill="#0ACF83" d="M8.5 15a3 3 0 1 0 3.5 2.95V15H8.5z" />
            </svg>
        );
    }

    if (rawId === 'vercel') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <polygon points="12,3 22,20 2,20" fill="#111827" />
            </svg>
        );
    }

    if (rawId === 'context7') {
        return (
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                <rect x="2" y="2" width="20" height="20" rx="5" fill="#10B981" />
                <text x="12" y="15.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">C7</text>
            </svg>
        );
    }

    const domain = resolveBrandDomain(plugin);
    if (domain && !imgFailed) {
        return (
            <img
                className="plugin-brand-img"
                src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
                alt=""
                width={size}
                height={size}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
            />
        );
    }

    const color = hashColor(rawId || name || 'plugin');
    let Icon = Plug;
    if (name.includes('design') || name.includes('brand') || name.includes('creative')) Icon = Palette;
    else if (name.includes('code') || name.includes('engineer') || name.includes('dev')) Icon = Code2;
    else if (name.includes('data') || name.includes('finance') || name.includes('sales')) Icon = BarChart3;
    else if (name.includes('legal')) Icon = Scale;
    else if (name.includes('marketing')) Icon = Megaphone;
    else if (name.includes('support')) Icon = Headphones;
    else if (name.includes('bio')) Icon = Microscope;
    else if (name.includes('human') || name.includes('hr')) Icon = Users;
    else if (name.includes('security')) Icon = ShieldCheck;
    else if (name.includes('search')) Icon = Search;
    else if (name.includes('pdf')) Icon = FileText;
    else if (name.includes('product') || name.includes('management')) Icon = Layers;
    else if (name.includes('business') || name.includes('operations')) Icon = Briefcase;
    else if (name.includes('financial')) Icon = DollarSign;
    else if (name.includes('superpowers') || plugin?.kind === 'Skill') Icon = Sparkles;
    else if (plugin?.kind === 'Connector') Icon = Terminal;
    else Icon = Database;

    return (
        <span className="plugin-color-icon" style={{ background: color.bg, color: color.fg }}>
            <Icon size={18} />
        </span>
    );
}
