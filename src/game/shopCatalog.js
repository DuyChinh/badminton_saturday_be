// In-game shop: gear bought with coins won in matches. The server is the source of truth for
// prices and stats; the frontend gets this list from GET /api/game/shop.
//
// Brand and model names are the real product lines; specs are reference values for flavour
// (they vary by version and grip size). Logos are redrawn in CSS on the page, never copied.
//
// stats (percent bonuses, all small on purpose; capped in combine() below):
//   power     - shot speed (rackets)
//   control   - stroke quality / accuracy (rackets)
//   speed     - footwork speed (shoes)
//   endurance - slower drain of both stamina bars (shoes, clothes, light rackets)
// Gear stats apply in bot matches and friendly matches. Ranked matches ignore them.

const CATALOG = [
  // ---- starter kit: everyone owns it
  { id: 'basic-racket', type: 'racket', brand: 'basic', name: 'Vợt tập phổ thông', price: 0, stats: {}, specs: { weight: '5U (~78 g)', balance: 'Cân bằng', flex: 'Dẻo', tension: '≤ 22 lbs', style: 'Làm quen' }, look: { color: '#9CA3AF', accent: '#E5E7EB' } },
  { id: 'basic-shoes', type: 'shoes', brand: 'basic', name: 'Giày thể thao', price: 0, stats: {}, specs: { weight: '~360 g', cushion: 'Đệm EVA', sole: 'Cao su thường' }, look: { color: '#F4F6F8', accent: '#9CA3AF' } },
  { id: 'basic-shirt', type: 'shirt', brand: 'basic', name: 'Áo CLB Thứ Bảy', price: 0, stats: {}, specs: { fabric: 'Polyester', fit: 'Regular' }, look: { color: '#10B981', accent: '#065F46' } },
  { id: 'basic-shorts', type: 'shorts', brand: 'basic', name: 'Quần đùi đen', price: 0, stats: {}, specs: { fabric: 'Polyester', fit: 'Regular' }, look: { color: '#141B26', accent: '#374151' } },

  // ---- rackets
  { id: 'yonex-astrox-99-pro', type: 'racket', brand: 'yonex', name: 'Astrox 99 Pro', price: 1500, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu (~305 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Tấn công, đập uy lực' }, look: { color: '#B3121B', accent: '#F5F5F5' } },
  { id: 'yonex-nanoflare-800-pro', type: 'racket', brand: 'yonex', name: 'Nanoflare 800 Pro', price: 1300, stats: { power: 1, control: 3, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Nhẹ đầu (~290 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Tốc độ, phản tạt' }, look: { color: '#0E5E4E', accent: '#C9F31D' } },
  { id: 'yonex-arcsaber-11-pro', type: 'racket', brand: 'yonex', name: 'Arcsaber 11 Pro', price: 1200, stats: { power: 2, control: 4 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng (~300 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Kiểm soát, đặt cầu' }, look: { color: '#7A1F2B', accent: '#C0C0C0' } },
  { id: 'yonex-nanoflare-001', type: 'racket', brand: 'yonex', name: 'Nanoflare 001 Feel', price: 300, stats: { control: 1, endurance: 3 }, specs: { weight: '5U (~78 g)', balance: 'Nhẹ đầu', flex: 'Dẻo', tension: '≤ 27 lbs', style: 'Nhẹ tay, dễ chơi' }, look: { color: '#1E88E5', accent: '#FFFFFF' } },
  { id: 'lining-axforce-100', type: 'racket', brand: 'lining', name: 'Axforce 100', price: 1400, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Tấn công toàn diện' }, look: { color: '#1C1C1C', accent: '#D4A017' } },
  { id: 'lining-halbertec-8000', type: 'racket', brand: 'lining', name: 'Halbertec 8000', price: 1100, stats: { power: 2, control: 4 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Trung bình cứng', tension: '≤ 30 lbs', style: 'Điều cầu, phòng thủ' }, look: { color: '#F2F2F2', accent: '#E60012' } },
  { id: 'lining-aeronaut-9000', type: 'racket', brand: 'lining', name: 'Aeronaut 9000', price: 1000, stats: { power: 3, control: 2 }, specs: { weight: '3U (~88 g)', balance: 'Hơi nặng đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Đập sâu, ổn định' }, look: { color: '#0057B8', accent: '#FFFFFF' } },
  { id: 'lining-windstorm-72', type: 'racket', brand: 'lining', name: 'Windstorm 72', price: 350, stats: { power: 1, endurance: 4 }, specs: { weight: '6U (~72 g)', balance: 'Cân bằng', flex: 'Trung bình', tension: '≤ 30 lbs', style: 'Siêu nhẹ' }, look: { color: '#E11D48', accent: '#F8FAFC' } },
  { id: 'victor-thruster-ryuga-2', type: 'racket', brand: 'victor', name: 'Thruster Ryuga II', price: 1400, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Đập nặng' }, look: { color: '#5B0F12', accent: '#C9A227' } },
  { id: 'victor-auraspeed-100x', type: 'racket', brand: 'victor', name: 'Auraspeed 100X', price: 1200, stats: { power: 2, control: 3, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nhẹ đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Tốc độ, đánh nhanh' }, look: { color: '#0A3D91', accent: '#9BE3FF' } },
  { id: 'victor-jetspeed-s12', type: 'racket', brand: 'victor', name: 'Jetspeed S12', price: 1000, stats: { power: 1, control: 4, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Lưới, phản tạt' }, look: { color: '#14213D', accent: '#FCA311' } },
  { id: 'victor-brave-sword-12', type: 'racket', brand: 'victor', name: 'Brave Sword 12', price: 450, stats: { power: 1, control: 2 }, specs: { weight: '3U (~88 g)', balance: 'Cân bằng', flex: 'Trung bình', tension: '≤ 28 lbs', style: 'Toàn diện' }, look: { color: '#2B2D42', accent: '#EF233C' } },

  // ---- shoes
  { id: 'yonex-pc-65z3', type: 'shoes', brand: 'yonex', name: 'Power Cushion 65 Z3', price: 800, stats: { speed: 3, endurance: 6 }, specs: { weight: '~330 g', cushion: 'Power Cushion+', sole: 'Cao su chống trượt' }, look: { color: '#FFFFFF', accent: '#0B5394' } },
  { id: 'yonex-eclipsion-z3', type: 'shoes', brand: 'yonex', name: 'Power Cushion Eclipsion Z3', price: 700, stats: { speed: 2, endurance: 8 }, specs: { weight: '~350 g', cushion: 'Power Cushion+', sole: 'Ôm chân, ổn định' }, look: { color: '#1F2937', accent: '#F59E0B' } },
  { id: 'yonex-aerus-z2', type: 'shoes', brand: 'yonex', name: 'Power Cushion Aerus Z2', price: 900, stats: { speed: 5, endurance: 3 }, specs: { weight: '~270 g', cushion: 'Power Cushion', sole: 'Siêu nhẹ' }, look: { color: '#E0F2FE', accent: '#0EA5E9' } },
  { id: 'lining-saga-2-pro', type: 'shoes', brand: 'lining', name: 'Saga II Pro', price: 650, stats: { speed: 3, endurance: 5 }, specs: { weight: '~320 g', cushion: 'Boom Fiber', sole: 'Cao su TUFF RB' }, look: { color: '#FFFFFF', accent: '#E60012' } },
  { id: 'lining-ranger', type: 'shoes', brand: 'lining', name: 'Ranger', price: 400, stats: { speed: 2, endurance: 3 }, specs: { weight: '~340 g', cushion: 'Cushion Pad', sole: 'Cao su' }, look: { color: '#111827', accent: '#F87171' } },
  { id: 'victor-a970ace', type: 'shoes', brand: 'victor', name: 'A970ACE', price: 750, stats: { speed: 4, endurance: 5 }, specs: { weight: '~310 g', cushion: 'ENERGYMAX 3.0', sole: 'Cao su VSR' }, look: { color: '#F8FAFC', accent: '#1D4ED8' } },
  { id: 'victor-a362', type: 'shoes', brand: 'victor', name: 'A362', price: 300, stats: { speed: 2, endurance: 2 }, specs: { weight: '~340 g', cushion: 'ENERGYMAX', sole: 'Cao su' }, look: { color: '#E5E7EB', accent: '#DC2626' } },

  // ---- shirts
  { id: 'yonex-tour-shirt', type: 'shirt', brand: 'yonex', name: 'Áo thi đấu Yonex Tour', price: 250, stats: { endurance: 3 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#123C7C', accent: '#7DD3FC' } },
  { id: 'yonex-lime-shirt', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Lime', price: 200, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Regular' }, look: { color: '#A3E635', accent: '#1A2E05' } },
  { id: 'lining-team-shirt', type: 'shirt', brand: 'lining', name: 'Áo đội tuyển Li-Ning', price: 250, stats: { endurance: 3 }, specs: { fabric: 'AT DRY', fit: 'Athletic' }, look: { color: '#D7141A', accent: '#FCD34D' } },
  { id: 'victor-pro-shirt', type: 'shirt', brand: 'victor', name: 'Áo Victor Pro', price: 220, stats: { endurance: 2 }, specs: { fabric: 'Dry Tech', fit: 'Athletic' }, look: { color: '#1E3A8A', accent: '#F43F5E' } },

  // ---- shorts
  { id: 'yonex-shorts', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Tour', price: 150, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Regular' }, look: { color: '#0F172A', accent: '#38BDF8' } },
  { id: 'lining-shorts', type: 'shorts', brand: 'lining', name: 'Quần Li-Ning trắng', price: 150, stats: { endurance: 2 }, specs: { fabric: 'AT DRY', fit: 'Regular' }, look: { color: '#F1F5F9', accent: '#E60012' } },
  { id: 'victor-shorts', type: 'shorts', brand: 'victor', name: 'Quần Victor navy', price: 120, stats: { endurance: 1 }, specs: { fabric: 'Dry Tech', fit: 'Regular' }, look: { color: '#1E293B', accent: '#60A5FA' } },
];

const BY_ID = new Map(CATALOG.map((it) => [it.id, it]));
const SLOTS = ['racket', 'shoes', 'shirt', 'shorts'];
const STARTER = { racket: 'basic-racket', shoes: 'basic-shoes', shirt: 'basic-shirt', shorts: 'basic-shorts' };
const CAPS = { power: 4, control: 4, speed: 5, endurance: 18 };

// Coins
const REVIVE_PRICE = 120;
const BOT_COINS = [60, 120, 200, 300, 450]; // per win, by bot level (~6 mid-level wins buy a racket)
const BOT_COINS_DAILY_CAP = 1500;
const ONLINE_COINS = { ranked: 300, friendly: 150 }; // per win
const ONLINE_COINS_DAILY_CAP = 2000;
const START_COINS = 300;

// Equipped item ids (missing slots fall back to the starter kit).
function equippedOf(prof) {
  const eq = (prof && prof.equipped) || {};
  const out = {};
  for (const slot of SLOTS) out[slot] = BY_ID.has(eq[slot]) ? eq[slot] : STARTER[slot];
  return out;
}

// Summed, capped stat bonuses of an equipped set.
function combine(equipped) {
  const total = { power: 0, control: 0, speed: 0, endurance: 0 };
  for (const slot of SLOTS) {
    const it = BY_ID.get(equipped[slot]);
    for (const [k, v] of Object.entries((it && it.stats) || {})) total[k] = (total[k] || 0) + v;
  }
  for (const k of Object.keys(total)) total[k] = Math.min(CAPS[k], total[k]);
  return total;
}

module.exports = {
  CATALOG,
  BY_ID,
  SLOTS,
  STARTER,
  CAPS,
  REVIVE_PRICE,
  BOT_COINS,
  BOT_COINS_DAILY_CAP,
  ONLINE_COINS,
  ONLINE_COINS_DAILY_CAP,
  START_COINS,
  equippedOf,
  combine,
};
