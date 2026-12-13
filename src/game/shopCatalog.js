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
  // ---- starter kit: every new player receives 2 contrasting starter shirts randomly + basic racket/shoes/shorts
  { id: 'basic-racket', type: 'racket', brand: 'basic', name: 'Vợt tập phổ thông', price: 0, stats: {}, specs: { weight: '5U (~78 g)', balance: 'Cân bằng', flex: 'Dẻo', tension: '≤ 22 lbs', style: 'Làm quen' }, look: { color: '#14181F', accent: '#DC2626' } },
  { id: 'basic-shoes', type: 'shoes', brand: 'basic', name: 'Giày thể thao', price: 0, stats: {}, specs: { weight: '~360 g', cushion: 'Đệm EVA', sole: 'Cao su gum' }, look: { color: '#F4F6F8', accent: '#C8102E' } },
  { id: 'basic-shorts', type: 'shorts', brand: 'basic', name: 'Quần đùi đen', price: 0, stats: {}, specs: { fabric: 'Polyester', fit: 'Regular' }, look: { color: '#141B26', accent: '#374151' } },

  // 6 distinct starter club shirts (new players get 2 contrasting shirts assigned randomly to avoid color clashes)
  { id: 'basic-shirt', type: 'shirt', brand: 'basic', name: 'Áo CLB Trắng Hỏa Long', price: 0, starterPool: true, tone: 'light', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#C8102E', accent2: '#F59E0B', pattern: 'hoa-long', collar: 'crew' } },
  { id: 'starter-shirt-navy', type: 'shirt', brand: 'basic', name: 'Áo CLB Xanh Navy', price: 0, starterPool: true, tone: 'dark', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#14357A', accent: '#38BDF8', accent2: '#FACC15', pattern: 'dragon', collar: 'crew' } },
  { id: 'starter-shirt-crimson', type: 'shirt', brand: 'basic', name: 'Áo CLB Đỏ Rồng Vàng', price: 0, starterPool: true, tone: 'red', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#C8102E', accent: '#FACC15', accent2: '#F97316', pattern: 'dragon', collar: 'crew' } },
  { id: 'starter-shirt-emerald', type: 'shirt', brand: 'basic', name: 'Áo CLB Xanh Lục Bảo', price: 0, starterPool: true, tone: 'green', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#0F766E', accent: '#34D399', accent2: '#F8FAFC', pattern: 'dragon', collar: 'crew' } },
  { id: 'starter-shirt-obsidian', type: 'shirt', brand: 'basic', name: 'Áo CLB Đen Vàng Kim', price: 0, starterPool: true, tone: 'dark', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#16181F', accent: '#F59E0B', accent2: '#FDE047', pattern: 'dragon', collar: 'crew' } },
  { id: 'starter-shirt-sky', type: 'shirt', brand: 'basic', name: 'Áo CLB Xanh Thiên Thanh', price: 0, starterPool: true, tone: 'blue', stats: {}, specs: { fabric: 'Cool Dry', fit: 'Athletic' }, look: { color: '#2563EB', accent: '#BAE6FD', accent2: '#FFFFFF', pattern: 'dragon', collar: 'crew' } },

  // ---- rackets
  // Yonex
  { id: 'yonex-astrox-100zz', type: 'racket', brand: 'yonex', name: 'Yonex Astrox 100 ZZ', price: 1600, stats: { power: 4, control: 2 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu (~307 mm)', flex: 'Siêu cứng', tension: '≤ 28 lbs', style: 'Đập cầu uy lực tối đa' }, look: { color: '#1B2A4A', accent: '#E11D48' } },
  { id: 'yonex-nanoflare-1000z', type: 'racket', brand: 'yonex', name: 'Yonex Nanoflare 1000Z', price: 1550, stats: { power: 3, control: 3, endurance: 4 }, specs: { weight: '4U (~83 g)', balance: 'Nhẹ đầu (~292 mm)', flex: 'Siêu cứng', tension: '≤ 28 lbs', style: 'Tốc độ cực đại, phản tạt' }, look: { color: '#EAB308', accent: '#111827' } },
  { id: 'yonex-astrox-99-pro', type: 'racket', brand: 'yonex', name: 'Yonex Astrox 99 Pro', price: 1500, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu (~305 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Tấn công, đập uy lực' }, look: { color: '#B3121B', accent: '#F5F5F5' } },
  { id: 'yonex-astrox-88d-pro', type: 'racket', brand: 'yonex', name: 'Yonex Astrox 88D Pro', price: 1450, stats: { power: 4, control: 1, endurance: 2 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu (~302 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Đánh đôi cầu sau, ép sân' }, look: { color: '#1E293B', accent: '#38BDF8' } },
  { id: 'yonex-nanoflare-800-pro', type: 'racket', brand: 'yonex', name: 'Yonex Nanoflare 800 Pro', price: 1300, stats: { power: 1, control: 3, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Nhẹ đầu (~290 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Tốc độ, phản tạt' }, look: { color: '#0E5E4E', accent: '#C9F31D' } },
  { id: 'yonex-arcsaber-11-pro', type: 'racket', brand: 'yonex', name: 'Yonex Arcsaber 11 Pro', price: 1200, stats: { power: 2, control: 4 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng (~300 mm)', flex: 'Cứng', tension: '≤ 28 lbs', style: 'Kiểm soát, đặt cầu' }, look: { color: '#7A1F2B', accent: '#C0C0C0' } },
  { id: 'yonex-astrox-77-pro', type: 'racket', brand: 'yonex', name: 'Yonex Astrox 77 Pro', price: 1150, stats: { power: 3, control: 3 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nặng đầu (~298 mm)', flex: 'Trung bình', tension: '≤ 28 lbs', style: 'Công thủ toàn diện' }, look: { color: '#111827', accent: '#F97316' } },
  { id: 'yonex-nanoflare-001', type: 'racket', brand: 'yonex', name: 'Yonex Nanoflare 001 Feel', price: 300, stats: { control: 1, endurance: 3 }, specs: { weight: '5U (~78 g)', balance: 'Nhẹ đầu', flex: 'Dẻo', tension: '≤ 27 lbs', style: 'Nhẹ tay, dễ chơi' }, look: { color: '#1E88E5', accent: '#FFFFFF' } },

  // Li-Ning
  { id: 'lining-axforce-90-dragon', type: 'racket', brand: 'lining', name: 'Li-Ning Axforce 90 Dragon Max', price: 1500, stats: { power: 4, control: 2 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu (~305 mm)', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Đập cầu mạnh, trục 6.2 mm' }, look: { color: '#0F172A', accent: '#EF4444' } },
  { id: 'lining-axforce-100', type: 'racket', brand: 'lining', name: 'Li-Ning Axforce 100', price: 1400, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Tấn công toàn diện' }, look: { color: '#1C1C1C', accent: '#D4A017' } },
  { id: 'lining-bladex-900-sun', type: 'racket', brand: 'lining', name: 'Li-Ning BladeX 900 Sun Max', price: 1350, stats: { power: 2, control: 3, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Nhẹ đầu (~292 mm)', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Phản tạt nhanh, đánh đôi' }, look: { color: '#EA580C', accent: '#FEF08A' } },
  { id: 'lining-halbertec-9000', type: 'racket', brand: 'lining', name: 'Li-Ning Halbertec 9000', price: 1300, stats: { power: 2, control: 4, endurance: 2 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Trung bình cứng', tension: '≤ 30 lbs', style: 'Kiểm soát đỉnh cao' }, look: { color: '#0D9488', accent: '#C084FC' } },
  { id: 'lining-halbertec-8000', type: 'racket', brand: 'lining', name: 'Li-Ning Halbertec 8000', price: 1100, stats: { power: 2, control: 4 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Trung bình cứng', tension: '≤ 30 lbs', style: 'Điều cầu, phòng thủ' }, look: { color: '#F2F2F2', accent: '#E60012' } },
  { id: 'lining-aeronaut-9000', type: 'racket', brand: 'lining', name: 'Li-Ning Aeronaut 9000', price: 1000, stats: { power: 3, control: 2 }, specs: { weight: '3U (~88 g)', balance: 'Hơi nặng đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Đập sâu, ổn định' }, look: { color: '#0057B8', accent: '#FFFFFF' } },
  { id: 'lining-tectonic-7', type: 'racket', brand: 'lining', name: 'Li-Ning Tectonic 7', price: 850, stats: { power: 3, control: 2 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nặng đầu', flex: 'Trung bình', tension: '≤ 30 lbs', style: 'Công thủ linh hoạt' }, look: { color: '#1E3A8A', accent: '#F59E0B' } },
  { id: 'lining-windstorm-72', type: 'racket', brand: 'lining', name: 'Li-Ning Windstorm 72', price: 350, stats: { power: 1, endurance: 4 }, specs: { weight: '6U (~72 g)', balance: 'Cân bằng', flex: 'Trung bình', tension: '≤ 30 lbs', style: 'Siêu nhẹ' }, look: { color: '#E11D48', accent: '#F8FAFC' } },

  // Victor
  { id: 'victor-thruster-ryuga-metallic', type: 'racket', brand: 'victor', name: 'Victor Thruster Ryuga Metallic', price: 1550, stats: { power: 4, control: 2 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Đập uy lực, khung kim loại' }, look: { color: '#111827', accent: '#DC2626' } },
  { id: 'victor-thruster-ryuga-2', type: 'racket', brand: 'victor', name: 'Victor Thruster Ryuga II', price: 1400, stats: { power: 4, control: 1 }, specs: { weight: '4U (~83 g)', balance: 'Nặng đầu', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Đập nặng' }, look: { color: '#5B0F12', accent: '#C9A227' } },
  { id: 'victor-auraspeed-90k-metallic', type: 'racket', brand: 'victor', name: 'Victor Auraspeed 90K Metallic', price: 1400, stats: { power: 3, control: 3, endurance: 4 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nhẹ đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Tốc độ bùng nổ, cầu ngang' }, look: { color: '#1D4ED8', accent: '#F43F5E' } },
  { id: 'victor-thruster-f-ultra', type: 'racket', brand: 'victor', name: 'Victor Thruster F Ultra', price: 1350, stats: { power: 3, control: 3 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nặng đầu', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Tấn công chính xác, đũa 5.8 mm' }, look: { color: '#0F172A', accent: '#EAB308' } },
  { id: 'victor-auraspeed-100x', type: 'racket', brand: 'victor', name: 'Victor Auraspeed 100X', price: 1200, stats: { power: 2, control: 3, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Hơi nhẹ đầu', flex: 'Cứng', tension: '≤ 30 lbs', style: 'Tốc độ, đánh nhanh' }, look: { color: '#0A3D91', accent: '#9BE3FF' } },
  { id: 'victor-drive-x-10-metallic', type: 'racket', brand: 'victor', name: 'Victor DriveX 10 Metallic', price: 1100, stats: { power: 2, control: 4, endurance: 2 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Cứng', tension: '≤ 29 lbs', style: 'Điều cầu ổn định' }, look: { color: '#164E63', accent: '#38BDF8' } },
  { id: 'victor-jetspeed-s12', type: 'racket', brand: 'victor', name: 'Victor Jetspeed S12 II', price: 1000, stats: { power: 1, control: 4, endurance: 5 }, specs: { weight: '4U (~83 g)', balance: 'Cân bằng', flex: 'Cứng', tension: '≤ 31 lbs', style: 'Lưới, phản tạt' }, look: { color: '#14213D', accent: '#FCA311' } },
  { id: 'victor-brave-sword-12', type: 'racket', brand: 'victor', name: 'Victor Brave Sword 12', price: 450, stats: { power: 1, control: 2 }, specs: { weight: '3U (~88 g)', balance: 'Cân bằng', flex: 'Trung bình', tension: '≤ 28 lbs', style: 'Toàn diện' }, look: { color: '#2B2D42', accent: '#EF233C' } },

  // ---- shoes
  // Yonex
  { id: 'yonex-aerus-z2', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion Aerus Z2', price: 900, stats: { speed: 5, endurance: 3 }, specs: { weight: '~270 g', cushion: 'Power Cushion+', sole: 'Siêu nhẹ, Radial Blade' }, look: { color: '#E0F2FE', accent: '#0EA5E9' } },
  { id: 'yonex-comfort-z3', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion Comfort Z3', price: 850, stats: { speed: 3, endurance: 8 }, specs: { weight: '~345 g', cushion: 'Power Cushion+ toàn đế', sole: 'Êm tối đa, bảo vệ gối' }, look: { color: '#18181B', accent: '#2DD4BF' } },
  { id: 'yonex-pc-65z3', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion 65 Z3', price: 800, stats: { speed: 3, endurance: 6 }, specs: { weight: '~330 g', cushion: 'Power Cushion+', sole: 'Cao su Radial Blade' }, look: { color: '#FFFFFF', accent: '#0B5394' } },
  { id: 'yonex-eclipsion-z3', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion Eclipsion Z3', price: 750, stats: { speed: 2, endurance: 8 }, specs: { weight: '~350 g', cushion: 'Power Cushion+', sole: 'Ôm chân, ổn định cao' }, look: { color: '#1F2937', accent: '#F59E0B' } },
  { id: 'yonex-cascade-drive', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion Cascade Drive', price: 550, stats: { speed: 3, endurance: 4 }, specs: { weight: '~320 g', cushion: 'Power Cushion', sole: 'Bám sân tốt, đa năng' }, look: { color: '#F8FAFC', accent: '#E11D48' } },
  { id: 'yonex-strider-flow', type: 'shoes', brand: 'yonex', name: 'Yonex Power Cushion Strider Flow', price: 350, stats: { speed: 2, endurance: 3 }, specs: { weight: '~330 g', cushion: 'Power Cushion', sole: 'Nhẹ, dễ đi cho người mới' }, look: { color: '#1E3A8A', accent: '#A3E635' } },

  // Li-Ning
  { id: 'lining-blade-pro', type: 'shoes', brand: 'lining', name: 'Li-Ning Blade Pro', price: 900, stats: { speed: 5, endurance: 4 }, specs: { weight: '~305 g', cushion: 'Li-Ning BOOM + Carbon', sole: 'TUFF RB, bật nhảy bùng nổ' }, look: { color: '#F8FAFC', accent: '#D4A017' } },
  { id: 'lining-shadow-3', type: 'shoes', brand: 'lining', name: 'Li-Ning Shadow 3', price: 850, stats: { speed: 4, endurance: 7 }, specs: { weight: '~320 g', cushion: 'Dual BOOM + Carbon', sole: 'Ôm cổ chân, giảm chấn tốt' }, look: { color: '#0F172A', accent: '#22C55E' } },
  { id: 'lining-yunting-2', type: 'shoes', brand: 'lining', name: 'Li-Ning Yun Ting II', price: 780, stats: { speed: 4, endurance: 6 }, specs: { weight: '~315 g', cushion: 'Li-Ning BOOM', sole: 'Thoáng khí, linh hoạt' }, look: { color: '#ECFEFF', accent: '#0891B2' } },
  { id: 'lining-saga-2-pro', type: 'shoes', brand: 'lining', name: 'Li-Ning Saga II Pro', price: 650, stats: { speed: 3, endurance: 5 }, specs: { weight: '~320 g', cushion: 'Boom Fiber', sole: 'Cao su TUFF RB' }, look: { color: '#FFFFFF', accent: '#E60012' } },
  { id: 'lining-ultra-fly', type: 'shoes', brand: 'lining', name: 'Li-Ning Ultra Max', price: 550, stats: { speed: 3, endurance: 4 }, specs: { weight: '~325 g', cushion: 'Li-Ning Cloud + Light Foam', sole: 'Chống mài mòn cao' }, look: { color: '#1E1B4B', accent: '#F43F5E' } },
  { id: 'lining-ranger', type: 'shoes', brand: 'lining', name: 'Li-Ning Ranger VI', price: 400, stats: { speed: 2, endurance: 3 }, specs: { weight: '~340 g', cushion: 'Cushion Pad', sole: 'Cao su bám sân' }, look: { color: '#111827', accent: '#F87171' } },

  // Victor
  { id: 'victor-p9200tty', type: 'shoes', brand: 'victor', name: 'Victor P9200TTY', price: 920, stats: { speed: 4, endurance: 7 }, specs: { weight: '~325 g', cushion: 'NEO DUPLEX + ENERGYMAX', sole: 'VSR siêu bám, ổn định cổ chân' }, look: { color: '#FFFFFF', accent: '#F59E0B' } },
  { id: 'victor-s82-3', type: 'shoes', brand: 'victor', name: 'Victor S82 III NitroLite', price: 860, stats: { speed: 5, endurance: 4 }, specs: { weight: '~295 g', cushion: 'NitroLite Midsole', sole: 'Dòng Speed siêu nhẹ, bứt tốc' }, look: { color: '#111827', accent: '#38BDF8' } },
  { id: 'victor-p8500-2', type: 'shoes', brand: 'victor', name: 'Victor P8500 II', price: 780, stats: { speed: 3, endurance: 7 }, specs: { weight: '~335 g', cushion: 'HYPEREVA', sole: 'Bảo vệ cổ chân, chuyên đánh đôi' }, look: { color: '#1E293B', accent: '#EF4444' } },
  { id: 'victor-a970ace', type: 'shoes', brand: 'victor', name: 'Victor A970ACE', price: 750, stats: { speed: 4, endurance: 5 }, specs: { weight: '~310 g', cushion: 'ENERGYMAX 3.0', sole: 'Cao su VSR' }, look: { color: '#F8FAFC', accent: '#1D4ED8' } },
  { id: 'victor-a170-2', type: 'shoes', brand: 'victor', name: 'Victor A170 II', price: 420, stats: { speed: 2, endurance: 4 }, specs: { weight: '~330 g', cushion: 'ENERGYMAX', sole: 'Êm chân, thoáng khí' }, look: { color: '#F1F5F9', accent: '#10B981' } },
  { id: 'victor-a362', type: 'shoes', brand: 'victor', name: 'Victor A362 II', price: 320, stats: { speed: 2, endurance: 2 }, specs: { weight: '~340 g', cushion: 'ENERGYMAX', sole: 'Cao su VSR' }, look: { color: '#E5E7EB', accent: '#DC2626' } },

  // ---- shirts
  // Yonex — Signature Dragon & Phoenix Collection + Tour Kits
  { id: 'yonex-hoa-long', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Hỏa Long', price: 420, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#C8102E', accent2: '#F59E0B', pattern: 'hoa-long', collar: 'crew', kit: 'hoa-long', shortsColor: '#7F1D1D', shoeColor: '#F8FAFC', shoeAccent: '#C8102E' } },
  { id: 'yonex-kim-phuong', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Kim Phượng', price: 420, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#142758', accent: '#F59E0B', accent2: '#F8FAFC', pattern: 'kim-phuong', collar: 'vneck', kit: 'kim-phuong', shortsColor: '#172554', shoeColor: '#1E3A8A', shoeAccent: '#F59E0B' } },
  { id: 'yonex-thanh-long', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Thanh Long', price: 400, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#5EB6EA', accent: '#1E40AF', accent2: '#E0F2FE', pattern: 'thanh-long', collar: 'crew', kit: 'thanh-long', shortsColor: '#1E3A8A', shoeColor: '#1D4ED8', shoeAccent: '#93C5FD' } },
  { id: 'yonex-long-phuong', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Long Phượng', price: 450, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#0B1E1D', accent: '#D4AF37', accent2: '#1F5C52', pattern: 'long-phuong', collar: 'vneck', kit: 'long-phuong', shortsColor: '#0F1F1D', shoeColor: '#132A27', shoeAccent: '#D4AF37' } },
  { id: 'yonex-all-england', type: 'shirt', brand: 'yonex', name: 'Áo Yonex All England White', price: 350, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#0B3D91', accent2: '#1FA64A', pattern: 'geo', collar: 'polo' } },
  { id: 'yonex-japan-red', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Japan Open', price: 320, stats: { endurance: 4 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#B91C1C', accent: '#FFFFFF', accent2: '#FDE047', pattern: 'wave', collar: 'vneck' } },
  { id: 'yonex-obsidian-gold', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Pro Obsidian', price: 300, stats: { endurance: 3 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#111827', accent: '#F59E0B', accent2: '#374151', pattern: 'lightning', collar: 'vneck' } },
  { id: 'yonex-tour-shirt', type: 'shirt', brand: 'yonex', name: 'Áo thi đấu Yonex Tour', price: 250, stats: { endurance: 3 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#123C7C', accent: '#38BDF8', accent2: '#F8FAFC', pattern: 'diagonal', collar: 'crew' } },
  { id: 'yonex-lime-shirt', type: 'shirt', brand: 'yonex', name: 'Áo Yonex Volt Lime', price: 200, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Regular' }, look: { color: '#84CC16', accent: '#0F172A', accent2: '#ECFCCB', pattern: 'chevron', collar: 'vneck' } },

  // Li-Ning — Signature Mythical Beast & Modern Edition + Tour Kits
  { id: 'lining-xich-long', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Xích Long', price: 420, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#C8102E', accent: '#FACC15', accent2: '#F97316', pattern: 'xich-long', collar: 'crew', kit: 'xich-long', shortsColor: '#141418', shoeColor: '#B91C1C', shoeAccent: '#FACC15' } },
  { id: 'lining-bach-ho', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Bạch Hổ', price: 400, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#1D4ED8', accent2: '#60A5FA', pattern: 'bach-ho', collar: 'vneck', kit: 'bach-ho', shortsColor: '#1E3A8A', shoeColor: '#2563EB', shoeAccent: '#F8FAFC' } },
  { id: 'lining-hoa-phuong', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Hỏa Phượng', price: 430, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#141418', accent: '#EA580C', accent2: '#FACC15', pattern: 'hoa-phuong', collar: 'vneck', kit: 'hoa-phuong', shortsColor: '#141418', shoeColor: '#18181B', shoeAccent: '#EA580C' } },
  { id: 'lining-hac-long', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Hắc Long', price: 440, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#0F2019', accent: '#A3E635', accent2: '#22C55E', pattern: 'hac-long', collar: 'crew', kit: 'hac-long', shortsColor: '#102019', shoeColor: '#15231D', shoeAccent: '#A3E635' } },
  { id: 'lining-thuy-mac', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Thủy Mặc', price: 410, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#1E293B', accent2: '#DC2626', pattern: 'ink-wash', collar: 'crew', shortsColor: '#1F2937' } },
  { id: 'lining-cyber-pulse', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Cyber Pulse', price: 430, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#1E1B4B', accent: '#D946EF', accent2: '#22D3EE', pattern: 'cyber-pulse', collar: 'vneck', shortsColor: '#1E1B4B' } },
  { id: 'lining-jade-horizon', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Jade Horizon', price: 420, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#166534', accent: '#D4AF37', accent2: '#F8FAFC', pattern: 'jade-horizon', collar: 'polo', shortsColor: '#14532D' } },
  { id: 'lining-aero-frost', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Aero Frost', price: 400, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#EFF6FF', accent: '#60A5FA', accent2: '#1D4ED8', pattern: 'aero-frost', collar: 'crew', shortsColor: '#E0F2FE' } },
  { id: 'lining-dragon-black', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Dragon Black', price: 340, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze', fit: 'Athletic' }, look: { color: '#141418', accent: '#E60012', accent2: '#F59E0B', pattern: 'lightning', collar: 'vneck' } },
  { id: 'lining-royal-gold', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Imperial Blue', price: 320, stats: { endurance: 4 }, specs: { fabric: 'AT DRY Freeze', fit: 'Athletic' }, look: { color: '#1E3A8A', accent: '#FBBF24', accent2: '#60A5FA', pattern: 'geo', collar: 'vneck' } },
  { id: 'lining-white-crimson', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Tour White', price: 300, stats: { endurance: 3 }, specs: { fabric: 'AT DRY', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#E60012', accent2: '#1E293B', pattern: 'chevron', collar: 'polo' } },
  { id: 'lining-jade-pro', type: 'shirt', brand: 'lining', name: 'Áo Li-Ning Jade Breeze', price: 280, stats: { endurance: 3 }, specs: { fabric: 'AT DRY', fit: 'Athletic' }, look: { color: '#0F766E', accent: '#99F6E4', accent2: '#F8FAFC', pattern: 'diagonal', collar: 'crew' } },
  { id: 'lining-team-shirt', type: 'shirt', brand: 'lining', name: 'Áo đội tuyển Li-Ning', price: 250, stats: { endurance: 3 }, specs: { fabric: 'AT DRY', fit: 'Athletic' }, look: { color: '#C8102E', accent: '#FCD34D', accent2: '#7F1D1D', pattern: 'wave', collar: 'vneck' } },

  // Victor — Pro Series + Tour Kits
  { id: 'victor-thunderbolt', type: 'shirt', brand: 'victor', name: 'Áo Victor Thunderbolt (Lôi Điện)', price: 440, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry Pro', fit: 'Athletic' }, look: { color: '#12121F', accent: '#8B5CF6', accent2: '#38BDF8', pattern: 'thunderbolt', collar: 'vneck', shortsColor: '#12121F' } },
  { id: 'victor-aura-prism', type: 'shirt', brand: 'victor', name: 'Áo Victor Aura Prism (Lăng Kính)', price: 420, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry Pro', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#2DD4BF', accent2: '#FB7185', pattern: 'prism', collar: 'crew', shortsColor: '#0F766E' } },
  { id: 'victor-carbon-kinetic', type: 'shirt', brand: 'victor', name: 'Áo Victor Carbon Kinetic (Tốc Độ)', price: 430, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry Pro', fit: 'Athletic' }, look: { color: '#1F2428', accent: '#A3E635', accent2: '#94A3B8', pattern: 'kinetic', collar: 'polo', shortsColor: '#18181B' } },
  { id: 'victor-solar-wave', type: 'shirt', brand: 'victor', name: 'Áo Victor Solar Wave (Sóng Nhiệt)', price: 420, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry Pro', fit: 'Athletic' }, look: { color: '#F97316', accent: '#1E3A8A', accent2: '#FDE047', pattern: 'solar-wave', collar: 'crew', shortsColor: '#1E3A8A' } },
  { id: 'victor-tty-white', type: 'shirt', brand: 'victor', name: 'Áo Victor TTY Gold Edition', price: 350, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry', fit: 'Athletic' }, look: { color: '#FFFFFF', accent: '#D97706', accent2: '#0A2A6B', pattern: 'geo', collar: 'vneck' } },
  { id: 'victor-stealth-purple', type: 'shirt', brand: 'victor', name: 'Áo Victor Ryuga Shadow', price: 320, stats: { endurance: 4 }, specs: { fabric: 'Perfect Dry', fit: 'Athletic' }, look: { color: '#1E1B4B', accent: '#C084FC', accent2: '#F43F5E', pattern: 'lightning', collar: 'polo' } },
  { id: 'victor-denmark-red', type: 'shirt', brand: 'victor', name: 'Áo Victor Denmark Open', price: 300, stats: { endurance: 3 }, specs: { fabric: 'Dry Tech', fit: 'Athletic' }, look: { color: '#991B1B', accent: '#F8FAFC', accent2: '#1D4ED8', pattern: 'diagonal', collar: 'crew' } },
  { id: 'victor-aurora-teal', type: 'shirt', brand: 'victor', name: 'Áo Victor Auraspeed Mint', price: 280, stats: { endurance: 3 }, specs: { fabric: 'Dry Tech', fit: 'Athletic' }, look: { color: '#064E3B', accent: '#34D399', accent2: '#A7F3D0', pattern: 'wave', collar: 'vneck' } },
  { id: 'victor-pro-shirt', type: 'shirt', brand: 'victor', name: 'Áo Victor Crown Navy', price: 220, stats: { endurance: 2 }, specs: { fabric: 'Dry Tech', fit: 'Athletic' }, look: { color: '#0F295C', accent: '#F43F5E', accent2: '#93C5FD', pattern: 'chevron', collar: 'vneck' } },

  // ---- shorts
  { id: 'yonex-shorts-hoa-long', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Hỏa Long Đỏ', price: 190, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#7F1D1D', accent: '#F59E0B', pattern: 'flame' } },
  { id: 'yonex-shorts-long-phuong', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Long Phượng', price: 190, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry Pro', fit: 'Athletic' }, look: { color: '#0F1F1D', accent: '#D4AF37', pattern: 'cloud' } },
  { id: 'yonex-shorts', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Tour Đen', price: 150, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Regular' }, look: { color: '#0F172A', accent: '#38BDF8' } },
  { id: 'yonex-shorts-white', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Tour Trắng', price: 160, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Regular' }, look: { color: '#F8FAFC', accent: '#0B3D91' } },
  { id: 'yonex-shorts-navy', type: 'shorts', brand: 'yonex', name: 'Quần Yonex Pro Navy', price: 180, stats: { endurance: 2 }, specs: { fabric: 'Very Cool Dry', fit: 'Athletic' }, look: { color: '#1E3A8A', accent: '#F59E0B' } },
  { id: 'lining-shorts-xich-long', type: 'shorts', brand: 'lining', name: 'Quần Li-Ning Xích Long', price: 190, stats: { endurance: 2 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#141418', accent: '#FACC15', pattern: 'flame' } },
  { id: 'lining-shorts-hac-long', type: 'shorts', brand: 'lining', name: 'Quần Li-Ning Hắc Long', price: 190, stats: { endurance: 2 }, specs: { fabric: 'AT DRY Freeze Pro', fit: 'Athletic' }, look: { color: '#102019', accent: '#A3E635', pattern: 'cloud' } },
  { id: 'lining-shorts', type: 'shorts', brand: 'lining', name: 'Quần Li-Ning Trắng', price: 150, stats: { endurance: 2 }, specs: { fabric: 'AT DRY', fit: 'Regular' }, look: { color: '#F1F5F9', accent: '#E60012' } },
  { id: 'lining-shorts-black', type: 'shorts', brand: 'lining', name: 'Quần Li-Ning Pro Đen Đỏ', price: 180, stats: { endurance: 2 }, specs: { fabric: 'AT DRY', fit: 'Athletic' }, look: { color: '#141418', accent: '#E60012' } },
  { id: 'victor-shorts', type: 'shorts', brand: 'victor', name: 'Quần Victor Navy', price: 120, stats: { endurance: 1 }, specs: { fabric: 'Dry Tech', fit: 'Regular' }, look: { color: '#1E293B', accent: '#60A5FA' } },
  { id: 'victor-shorts-white', type: 'shorts', brand: 'victor', name: 'Quần Victor Crown Trắng', price: 170, stats: { endurance: 2 }, specs: { fabric: 'Dry Tech', fit: 'Athletic' }, look: { color: '#F8FAFC', accent: '#D7141A' } },
];

const BY_ID = new Map(CATALOG.map((it) => [it.id, it]));
const SLOTS = ['racket', 'shoes', 'shirt', 'shorts'];
const STARTER_SHIRTS = CATALOG.filter((it) => it.starterPool).map((it) => it.id);
const STARTER = { racket: 'basic-racket', shoes: 'basic-shoes', shirt: 'basic-shirt', shirtAlt: 'starter-shirt-navy', shorts: 'basic-shorts' };
const CAPS = { power: 4, control: 4, speed: 5, endurance: 18 };

// Coins
const REVIVE_PRICE = 120;
const BOT_COINS = [60, 120, 200, 300, 450]; // per win, by bot level (~6 mid-level wins buy a racket)
const BOT_COINS_DAILY_CAP = 1500;
const ONLINE_COINS = { ranked: 300, friendly: 150 }; // per win
const ONLINE_COINS_DAILY_CAP = 2000;
const START_COINS = 300;

function hexToRgb(hex) {
  let h = String(hex || '#FFFFFF').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Perceptual color distance between two shirts (0 = identical, ~441 = max black-vs-white)
function shirtDistance(idA, idB) {
  if (!idA || !idB) return 400;
  if (idA === idB) return 0;
  const a = BY_ID.get(idA);
  const b = BY_ID.get(idB);
  const [r1, g1, b1] = hexToRgb(a?.look?.color);
  const [r2, g2, b2] = hexToRgb(b?.look?.color);
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db) * 0.55;
}

const SHIRT_CLASH_THRESHOLD = 130;

// Pick 2 contrasting random starter shirts for a brand-new player
function randomStarterShirts() {
  const pool = [...STARTER_SHIRTS];
  const primary = pool[Math.floor(Math.random() * pool.length)] || 'basic-shirt';
  const contrasting = pool.filter((id) => id !== primary && shirtDistance(primary, id) >= SHIRT_CLASH_THRESHOLD);
  const altPool = contrasting.length ? contrasting : pool.filter((id) => id !== primary);
  const secondary = altPool[Math.floor(Math.random() * altPool.length)] || 'starter-shirt-navy';
  return { shirt: primary, shirtAlt: secondary };
}

function contrastingShirtFor(shirtId, candidates = STARTER_SHIRTS) {
  let best = null;
  let bestDist = -1;
  for (const id of candidates) {
    if (!BY_ID.has(id) || id === shirtId) continue;
    const d = shirtDistance(shirtId, id);
    if (d > bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best || (shirtId === 'basic-shirt' ? 'starter-shirt-navy' : 'basic-shirt');
}

// Equipped item ids (missing slots fall back to the starter kit, always ensuring 2 contrasting shirts).
function equippedOf(prof) {
  const eq = (prof && prof.equipped) || {};
  const out = {};
  for (const slot of SLOTS) out[slot] = BY_ID.has(eq[slot]) ? eq[slot] : STARTER[slot];
  if (BY_ID.has(eq.shirtAlt) && eq.shirtAlt !== out.shirt) {
    out.shirtAlt = eq.shirtAlt;
  } else {
    out.shirtAlt = contrastingShirtFor(out.shirt, STARTER_SHIRTS);
  }
  return out;
}

// Home player keeps their chosen shirt; Away player switches to their 2nd shirt (or a contrasting shirt)
// whenever their shirt color clashes with Home's shirt!
function resolveMatchKits(homeGear, awayGear, awayOwned = []) {
  const home = { ...(homeGear || STARTER) };
  const away = { ...(awayGear || STARTER) };
  if (shirtDistance(home.shirt, away.shirt) >= SHIRT_CLASH_THRESHOLD) {
    return { home, away, awaySwapped: false };
  }
  // 1) Prefer Away player's designated 2nd shirt (shirtAlt) if it doesn't clash
  if (away.shirtAlt && BY_ID.has(away.shirtAlt) && shirtDistance(home.shirt, away.shirtAlt) >= SHIRT_CLASH_THRESHOLD) {
    return { home, away: { ...away, shirt: away.shirtAlt }, awaySwapped: true };
  }
  // 2) Otherwise pick the most contrasting shirt Away already owns
  const ownedShirts = (awayOwned || []).filter((id) => BY_ID.get(id)?.type === 'shirt' && id !== away.shirt);
  const bestOwned = contrastingShirtFor(home.shirt, ownedShirts);
  if (bestOwned && shirtDistance(home.shirt, bestOwned) >= SHIRT_CLASH_THRESHOLD) {
    return { home, away: { ...away, shirt: bestOwned }, awaySwapped: true };
  }
  // 3) Fallback to most contrasting starter shirt
  const fallback = contrastingShirtFor(home.shirt, STARTER_SHIRTS);
  return { home, away: { ...away, shirt: fallback }, awaySwapped: true };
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
  STARTER_SHIRTS,
  CAPS,
  REVIVE_PRICE,
  BOT_COINS,
  BOT_COINS_DAILY_CAP,
  ONLINE_COINS,
  ONLINE_COINS_DAILY_CAP,
  START_COINS,
  shirtDistance,
  randomStarterShirts,
  contrastingShirtFor,
  equippedOf,
  resolveMatchKits,
  combine,
};
