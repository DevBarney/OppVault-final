import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { getCategory, isCategorySlug } from '../../../lib/categories';
import { getOpportunity } from '../../../lib/data';
import { daysUntil, formatDate } from '../../../lib/dates';
import { TAGLINE } from '../../../lib/config';

// A branded share picture for every listing, drawn on request and cached by the CDN.
// It is what WhatsApp, LinkedIn, X and Facebook show when a listing link is shared.
export const alt = 'An opportunity on OppVault';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 3600;
export const runtime = 'nodejs';

const NAVY = '#04106b';
const GOLD = '#fbb800';
const SKY = '#0db4f8';

const asset = (name: string) => readFile(path.join(process.cwd(), 'lib', 'og', name));
const regular = asset('Poppins-Regular.ttf');
const bold = asset('Poppins-Bold.ttf');
const mark = asset('mark.png');

function cut(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function dateChip(deadline: string | null, label: string): string {
  const d = daysUntil(deadline);
  if (d === null) return 'Rolling, no fixed date';
  if (label !== 'Deadline') return formatDate(deadline);
  if (d < 0) return 'Closed';
  if (d === 0) return 'Closes today';
  if (d <= 14) return d === 1 ? 'Closes tomorrow' : `Closes in ${d} days`;
  return `Deadline ${formatDate(deadline)}`;
}

export default async function Image({ params }: { params: Promise<{ category: string; slug: string }> }) {
  const { category, slug } = await params;
  const cat = isCategorySlug(category) ? getCategory(category) : undefined;
  const item = cat && isCategorySlug(category) ? await getOpportunity(category, slug) : null;
  const [fontRegular, fontBold, markBytes] = await Promise.all([regular, bold, mark]);
  const markSrc = `data:image/png;base64,${markBytes.toString('base64')}`;

  const title = cut(item?.title ?? 'OppVault', 120);
  const fontSize = title.length > 90 ? 50 : title.length > 60 ? 58 : title.length > 36 ? 68 : 80;
  const provider = item?.provider ? cut(item.provider, 60) : '';
  const facts = [item?.funding, item?.location].filter((x): x is string => Boolean(x && x.trim())).map((x) => cut(x, 28));
  const chip = item ? dateChip(item.deadline, cat?.dateLabel ?? 'Deadline') : '';
  const hasCoupon = category === 'courses' && Boolean(item?.coupon_code && item.coupon_code.trim());
  const freeForNow = category === 'courses' && !hasCoupon && (item?.funding ?? '').trim().toLowerCase().startsWith('free with');
  const isFree = hasCoupon || freeForNow || (category === 'courses' && (item?.funding ?? '').trim().toLowerCase() === 'free');
  const closed = item ? (daysUntil(item.deadline) ?? 1) < 0 : false;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '56px 72px',
          color: '#ffffff',
          fontFamily: 'Poppins',
          backgroundColor: NAVY,
          backgroundImage: 'radial-gradient(circle at 92% 8%, #0332b3 0%, rgba(3,50,179,0) 55%), radial-gradient(circle at 0% 100%, rgba(13,180,248,0.28) 0%, rgba(13,180,248,0) 45%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={markSrc} width={64} height={62} alt="" />
            <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, marginLeft: 16, letterSpacing: -0.5 }}>OppVault</div>
          </div>
          <div style={{ display: 'flex', fontSize: isFree ? 34 : 24, fontWeight: 700, color: NAVY, backgroundColor: GOLD, padding: isFree ? '12px 34px' : '10px 26px', borderRadius: 999 }}>
            {hasCoupon ? 'FREE WITH COUPON' : freeForNow ? 'FREE FOR NOW' : isFree ? 'FREE COURSE' : cat?.singular ? cat.singular.charAt(0).toUpperCase() + cat.singular.slice(1) : 'Opportunity'}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1.5 }}>{title}</div>
          {provider ? <div style={{ display: 'flex', fontSize: 30, color: '#b9d4ff', marginTop: 22 }}>{provider}</div> : null}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {chip ? (
              <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, color: closed ? '#ffffff' : NAVY, backgroundColor: closed ? 'rgba(255,255,255,0.18)' : SKY, padding: '12px 28px', borderRadius: 999, marginRight: 14 }}>{chip}</div>
            ) : null}
            {facts.map((f) => (
              <div key={f} style={{ display: 'flex', fontSize: 24, color: '#ffffff', backgroundColor: 'rgba(255,255,255,0.12)', padding: '12px 24px', borderRadius: 999, marginRight: 14 }}>
                {f}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, color: GOLD }}>oppvault.app</div>
            <div style={{ display: 'flex', fontSize: 16, color: '#b9d4ff', marginTop: 4 }}>{TAGLINE}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Poppins', data: fontRegular.buffer.slice(fontRegular.byteOffset, fontRegular.byteOffset + fontRegular.byteLength) as ArrayBuffer, weight: 400, style: 'normal' },
        { name: 'Poppins', data: fontBold.buffer.slice(fontBold.byteOffset, fontBold.byteOffset + fontBold.byteLength) as ArrayBuffer, weight: 700, style: 'normal' },
      ],
    },
  );
}
