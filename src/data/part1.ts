import type { Question } from '../types/toeic';

export const PART1_QUESTIONS: Question[] = [
  {
    id: 'p1_d01',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'A woman is putting on a safety helmet.' },
      { key: 'B', text: 'A woman is examining plans laid out on a table.' },
      { key: 'C', text: 'Workers are assembling metal scaffolding behind the table.' },
      { key: 'D', text: 'Some blueprints have been rolled up inside a storage tube.' },
    ],
    answer: 'B',
    trapType: 'active-vs-passive',
    accent: 'US',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (B): kỹ sư nữ đang cúi xuống xem bản vẽ trải phẳng trên bàn. (A) sai vì cô ấy đã đội sẵn mũ bảo hộ trên đầu rồi (trạng thái `is wearing`, không phải hành động `is putting on`). (C) sai vì giàn giáo phía sau trống không có công nhân. (D) sai vì bản vẽ đang trải phẳng, không phải cuộn trong ống.',
    imageUrl: '/images/part1/p1_01.png',
    sceneDescription:
      'Realistic daylight editorial photograph at an active commercial construction site. One female civil engineer wearing a yellow hard hat already secured on her head, a high-visibility orange vest over a light blue button-down shirt, and safety glasses stands leaning slightly forward over a sturdy wooden folding table. Large white architectural and structural blueprint sheets are spread flat across the table and held down at two corners by a coffee mug and a tape measure. She points at a section drawing with a pen in her right hand. Directly behind her is empty multi-tier steel scaffolding standing against a partially finished concrete wall with no other workers visible anywhere in the frame. Crisp morning sunlight, medium wide shot, natural depth of field.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-US-AriaNeural',
        accent: 'US',
        text: '(A) A woman is putting on a safety helmet. (B) A woman is examining plans laid out on a table. (C) Workers are assembling metal scaffolding behind the table. (D) Some blueprints have been rolled up inside a storage tube.',
        audioUrl: '/audio/p1/p1_d01.mp3',
      },
    ],
  },
  {
    id: 'p1_d02',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Some office chairs are being moved out of the room.' },
      { key: 'B', text: 'Several laptops are open around the conference table.' },
      { key: 'C', text: 'A presenter is adjusting a wall-mounted display.' },
      { key: 'D', text: 'Chairs have been pushed up neatly around a table.' },
    ],
    answer: 'D',
    trapType: 'active-vs-passive',
    accent: 'UK',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (D): ảnh hoàn toàn không có người, dùng thể bị động `have been pushed up` mô tả trạng thái các ghế đã được đẩy gọn vào bàn. (A) và (C) là bẫy ETS kinh điển — dùng `being moved` / `is adjusting` đòi hỏi phải có người đang thao tác. (B) sai đối tượng vì mặt bàn hoàn toàn trống, không có laptop.',
    imageUrl: '/images/part1/p1_02.png',
    sceneDescription:
      'Realistic architectural interior photograph of a completely empty modern glass-walled conference room in a corporate office. A long rectangular light-oak meeting table sits in the center with zero laptops, notebooks, or people anywhere in the room; only a single glass water carafe and four stacked tumblers sit neatly in the middle. Eight dark gray mesh swivel chairs are tucked cleanly and symmetrically underneath the edges of the table. On the far drywall hangs a large dark wall-mounted video-conferencing monitor that is turned off, with a slim soundbar beneath it. A tall potted ficus tree stands in the sunlit corner beside floor-to-ceiling windows overlooking city buildings. Soft even daylight, sharp horizontal framing.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-GB-RyanNeural',
        accent: 'UK',
        text: '(A) Some office chairs are being moved out of the room. (B) Several laptops are open around the conference table. (C) A presenter is adjusting a wall-mounted display. (D) Chairs have been pushed up neatly around a table.',
        audioUrl: '/audio/p1/p1_d02.mp3',
      },
    ],
  },
  {
    id: 'p1_d03',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Two people are checking items stacked on pallets.' },
      { key: 'B', text: 'A forklift driver is lifting wooden crates onto a high shelf.' },
      { key: 'C', text: 'Boxes are scattered across the middle of the aisle.' },
      { key: 'D', text: 'A technician is climbing a tall rolling ladder.' },
    ],
    answer: 'A',
    trapType: 'object-mismatch',
    accent: 'AU',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (A): hai nhân viên kho đang kiểm tra các kiện hàng xếp ngay ngắn trên pallet. (B) sai vì xe nâng phía sau đang đỗ không người lái. (C) sai trạng thái (`scattered` là vứt bừa bãi, trái với xếp ngay ngắn). (D) sai hành động vì không ai leo thang cả.',
    imageUrl: '/images/part1/p1_03.png',
    sceneDescription:
      'Realistic documentary photograph inside a bright modern logistics warehouse with high industrial LED ceiling lights and clean epoxy concrete floors. Two warehouse workers wearing matching navy polo shirts and safety vests stand next to a wooden pallet loaded tightly with neatly stacked brown cardboard shipping boxes wrapped at the base. One male worker holds a handheld wireless barcode scanner pointing at a shipping label on a box, while a female colleague holds a tablet checklist beside him and looks at the label. Down the wide clear aisle in the background, an empty yellow forklift is parked stationary beside tall metal racking shelves filled with tidy pallets. No ladders are in use and no boxes are loose on the floor. Eye-level medium shot, sharp crisp lighting.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-AU-NatashaNeural',
        accent: 'AU',
        text: '(A) Two people are checking items stacked on pallets. (B) A forklift driver is lifting wooden crates onto a high shelf. (C) Boxes are scattered across the middle of the aisle. (D) A technician is climbing a tall rolling ladder.',
        audioUrl: '/audio/p1/p1_d03.mp3',
      },
    ],
  },
  {
    id: 'p1_d04',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'A customer is paying for a beverage with cash.' },
      { key: 'B', text: 'Several pastries are being placed inside a glass display case.' },
      { key: 'C', text: 'A worker is pouring liquid into a cup behind a counter.' },
      { key: 'D', text: 'Outdoor patio umbrellas have been opened along the sidewalk.' },
    ],
    answer: 'C',
    trapType: 'object-mismatch',
    accent: 'CA',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (C): nhân viên pha chế đang rót sữa vào tách sau quầy cà phê. (A) sai vì khách hàng đang đứng nhìn bảng menu phía trên, tay xách túi vải chứ không trả tiền mặt. (B) sai thể bị động tiếp diễn (`are being placed` cần người đang xếp bánh). (D) sai bối cảnh vì ảnh chụp hoàn toàn trong nhà.',
    imageUrl: '/images/part1/p1_04.png',
    sceneDescription:
      'Realistic indoor lifestyle photograph of a contemporary neighborhood coffee shop. Behind a smooth walnut-and-marble service counter, a male barista wearing a dark charcoal canvas apron over a white shirt holds a stainless-steel milk pitcher angled downward, pouring steamed milk into a white ceramic latte cup sitting on the espresso machine drip tray. A glass pastry display case sits closed beside the register with croissants already arranged untouched inside. On the customer side of the counter, one female customer wearing a beige trench coat stands facing upward toward the overhead chalkboard menu board with a canvas tote bag over her shoulder and both hands resting on the strap—no cash or wallet visible. Warm pendant lighting, wooden interior shelving, no outdoor patio visible.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-CA-LiamNeural',
        accent: 'CA',
        text: '(A) A customer is paying for a beverage with cash. (B) Several pastries are being placed inside a glass display case. (C) A worker is pouring liquid into a cup behind a counter. (D) Outdoor patio umbrellas have been opened along the sidewalk.',
        audioUrl: '/audio/p1/p1_d04.mp3',
      },
    ],
  },
  {
    id: 'p1_d05',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Passengers are boarding a train along the platform.' },
      { key: 'B', text: 'A traveler is reading a printed timetable beside a bench.' },
      { key: 'C', text: 'A digital sign is being installed beneath the roof.' },
      { key: 'D', text: 'A commuter is pulling wheeled luggage across the platform.' },
    ],
    answer: 'D',
    trapType: 'active-vs-passive',
    accent: 'US',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (D): một hành khách đang kéo vali có bánh xe trên sân ga. (A) sai vì không có đoàn tàu nào đang đón khách sát mép sân ga. (B) sai vì bảng lịch trình là màn hình điện tử trên cao, không ai cầm tờ lịch giấy. (C) sai vì màn hình đã lắp đặt hoàn chỉnh (`is being installed` là bẫy đang thi công).',
    imageUrl: '/images/part1/p1_05.png',
    sceneDescription:
      'Realistic outdoor architectural photograph of a modern urban commuter rail platform under a sleek curved steel-and-glass canopy. The concrete platform tracks are completely empty with no train at the station. In the foreground, a man in a dark blazer and slacks walks across the gray paving tiles pulling a black hardshell wheeled carry-on suitcase behind him by its extended handle. Further along the platform, two other commuters stand quietly beneath a fully mounted black overhead digital LED departure board displaying times. An empty slatted wooden bench sits to the right. No printed timetables, no ladders, and no maintenance crew appear anywhere. Overcast bright afternoon light, crisp wide shot.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-US-GuyNeural',
        accent: 'US',
        text: '(A) Passengers are boarding a train along the platform. (B) A traveler is reading a printed timetable beside a bench. (C) A digital sign is being installed beneath the roof. (D) A commuter is pulling wheeled luggage across the platform.',
        audioUrl: '/audio/p1/p1_d05.mp3',
      },
    ],
  },
  {
    id: 'p1_d06',
    part: 1,
    pool: 'drill',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Lampposts line a wooden walkway overlooking the water.' },
      { key: 'B', text: 'People are seated on benches along the shoreline.' },
      { key: 'C', text: 'A small boat is being tied to the railing.' },
      { key: 'D', text: 'Workers are replacing boards on the deck.' },
    ],
    answer: 'A',
    trapType: 'active-vs-passive',
    accent: 'UK',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (A): các cột đèn xếp thành hàng dọc lối đi lát gỗ hướng ra mặt nước (`line` = nằm dọc theo). (B), (C), (D) đều sai vì toàn bộ lối đi và mặt nước vắng người — đặc biệt (C) và (D) là bẫy `being tied` / `are replacing` cho ảnh tĩnh không có con người.',
    imageUrl: '/images/part1/p1_06.png',
    sceneDescription:
      'Realistic golden-hour landscape photograph of a completely deserted waterfront wooden boardwalk extending straight into the distance along a calm river harbor. A crisp row of tall matte-black metal lampposts with subtle warm string lights stretched between them lines the left edge of the planked timber walkway next to a stainless-steel cable safety railing overlooking open rippling water. Three empty wooden slat benches face the river at evenly spaced intervals. There are zero people, zero maintenance tools, and zero boats anywhere near the railing; only distant low city buildings appear across the water under a soft pastel late-afternoon sky. Balanced leading-line composition.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-GB-SoniaNeural',
        accent: 'UK',
        text: '(A) Lampposts line a wooden walkway overlooking the water. (B) People are seated on benches along the shoreline. (C) A small boat is being tied to the railing. (D) Workers are replacing boards on the deck.',
        audioUrl: '/audio/p1/p1_d06.mp3',
      },
    ],
  },
  {
    id: 'p1_m01',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Some technicians are carrying monitors down a hallway.' },
      { key: 'B', text: 'A row of computer keyboards is stacked on a desk.' },
      { key: 'C', text: 'Two specialists are working near an open equipment rack.' },
      { key: 'D', text: 'A server cabinet is being wheeled through a doorway.' },
    ],
    answer: 'C',
    trapType: 'object-mismatch',
    accent: 'AU',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (C): hai chuyên viên IT đang làm việc sát tủ thiết bị mạng mở cửa. (A) sai vì không ai bê màn hình. (B) sai vì không có bàn hay dãy bàn phím nào trong hành lang máy chủ. (D) sai vì tủ rack cố định trên sàn, không ai đẩy nó qua cửa.',
    imageUrl: '/images/part1/p1_07.png',
    sceneDescription:
      'Realistic editorial photograph inside a clean, brightly lit modern enterprise data center aisle with raised perforated gray floor tiles. On the left side, a tall black floor-standing server rack has its mesh front door swung open, revealing neat rows of horizontal network switches and neatly bundled blue and gray patch cables. Two IT specialists stand beside the open cabinet: one woman in glasses holding a rugged black tablet up at chest height, and one man reaching in with both hands to connect a blue Ethernet cable into a switch port. Neat rows of closed server cabinets continue down the corridor behind them. No desks, no stacked keyboards, no loose monitors, and no doorway visible. Cool balanced LED overhead lighting, sharp documentary style.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-AU-WilliamNeural',
        accent: 'AU',
        text: '(A) Some technicians are carrying monitors down a hallway. (B) A row of computer keyboards is stacked on a desk. (C) Two specialists are working near an open equipment rack. (D) A server cabinet is being wheeled through a doorway.',
        audioUrl: '/audio/p1/p1_m01.mp3',
      },
    ],
  },
  {
    id: 'p1_m02',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'A crew is setting up safety cones across the road.' },
      { key: 'B', text: 'Traffic cones have been lined up beside a piece of heavy machinery.' },
      { key: 'C', text: 'An operator is driving an excavator over freshly paved asphalt.' },
      { key: 'D', text: 'Pedestrians are crossing the street at a painted crosswalk.' },
    ],
    answer: 'B',
    trapType: 'active-vs-passive',
    accent: 'CA',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (B): cọc tiêu giao thông đã được xếp thành hàng dọc bên cạnh chiếc máy đào hạng nặng (`have been lined up` chỉ trạng thái tĩnh). (A) và (C) đều sai do dùng thì tiếp diễn (`is setting up`, `is driving`) trong khi hoàn toàn không có công nhân hay người lái. (D) sai vì không có người đi bộ hay vạch sang đường.',
    imageUrl: '/images/part1/p1_08.png',
    sceneDescription:
      'Realistic daytime municipal roadwork photograph showing a quiet cordoned-off section of smooth dark gray newly laid asphalt on a city street edge. A straight row of seven bright orange reflective traffic cones stands neatly aligned along the edge of the fresh pavement. Directly behind the row of cones rests a parked yellow tracked hydraulic excavator with its boom lowered and cab glass empty—clearly unattended with no operator inside. No construction crew, no pedestrians, and no painted crosswalk appear anywhere in the frame. Commercial brick storefronts and leafy street trees sit further back across the empty street under bright clear morning sunlight.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-CA-ClaraNeural',
        accent: 'CA',
        text: '(A) A crew is setting up safety cones across the road. (B) Traffic cones have been lined up beside a piece of heavy machinery. (C) An operator is driving an excavator over freshly paved asphalt. (D) Pedestrians are crossing the street at a painted crosswalk.',
        audioUrl: '/audio/p1/p1_m02.mp3',
      },
    ],
  },
  {
    id: 'p1_m03',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'A shopper is pushing a loaded cart toward the checkout.' },
      { key: 'B', text: 'Produce bags are hanging from a ceiling fixture.' },
      { key: 'C', text: 'A clerk is weighing fruit on a digital scale.' },
      { key: 'D', text: 'An employee is arranging fruit inside a wooden bin.' },
    ],
    answer: 'D',
    trapType: 'object-mismatch',
    accent: 'US',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (D): nhân viên siêu thị đang xếp táo vào khay gỗ. (A) sai vì xe đẩy ở xa đang trống và không có khách hàng đẩy. (B) sai vì túi nhựa đựng rau củ gắn trên giá thấp bên cạnh quầy, không treo từ trần. (C) sai đối tượng vì không có cân điện tử nào trên tay hay trước mặt nhân viên.',
    imageUrl: '/images/part1/p1_09.png',
    sceneDescription:
      'Realistic indoor photograph of a clean modern grocery store produce aisle. In the foreground, a smiling young store employee wearing a forest-green apron over a gray t-shirt stands beside a slanted multi-tiered wooden display bin filled with glossy red apples; he uses both hands to place red apples neatly into an empty corner of the crate. Beside him stands a waist-high metal dispenser holding a roll of clear plastic produce bags. No digital scale appears nearby. In the background toward the glass storefront entrance, a neat row of empty metal shopping carts is nested together with no shoppers pushing them. Bright overhead supermarket lighting, shallow depth of field.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-US-AriaNeural',
        accent: 'US',
        text: '(A) A shopper is pushing a loaded cart toward the checkout. (B) Produce bags are hanging from a ceiling fixture. (C) A clerk is weighing fruit on a digital scale. (D) An employee is arranging fruit inside a wooden bin.',
        audioUrl: '/audio/p1/p1_m03.mp3',
      },
    ],
  },
  {
    id: 'p1_m04',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'A receptionist is wearing a headset behind a curved desk.' },
      { key: 'B', text: 'Guests are unloading suitcases from a luggage cart.' },
      { key: 'C', text: 'Several brochures are being handed out to visitors.' },
      { key: 'D', text: 'A potted plant has been placed on top of the reception counter.' },
    ],
    answer: 'A',
    trapType: 'active-vs-passive',
    accent: 'UK',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (A): lễ tân đang đeo tai nghe ngồi phía sau quầy cong bằng đá. (B) sai vì xe đẩy hành lý đứng bên cạnh hoàn toàn trống, không có khách. (C) sai vì không có cảnh phát tờ rơi nào (`being handed out`). (D) sai vị trí vì chậu cây đặt trên sàn bên cạnh quầy, không phải trên mặt bàn.',
    imageUrl: '/images/part1/p1_10.png',
    sceneDescription:
      'Realistic interior architectural photograph of an upscale minimalist hotel lobby. Behind a sleek curved white marble reception desk, a female front-desk receptionist wearing a tailored navy blazer and a compact black single-ear wireless headset sits looking at a slim computer monitor on the desk. The top surface of the marble counter is clean and uncluttered, displaying only a brass bell and a neat wooden card holder—no plants on the counter. A tall ceramic planter holding a lush indoor palm sits directly on the polished stone floor beside the right end of the desk. Nearby stands an empty polished brass luggage trolley with zero suitcases and zero hotel guests in the frame. Warm indirect recessed lighting.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-GB-RyanNeural',
        accent: 'UK',
        text: '(A) A receptionist is wearing a headset behind a curved desk. (B) Guests are unloading suitcases from a luggage cart. (C) Several brochures are being handed out to visitors. (D) A potted plant has been placed on top of the reception counter.',
        audioUrl: '/audio/p1/p1_m04.mp3',
      },
    ],
  },
  {
    id: 'p1_m05',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'Workers are tilting solar panels toward the sun.' },
      { key: 'B', text: 'Several patio umbrellas are closed next to outdoor tables.' },
      { key: 'C', text: 'Employees are eating lunch along the glass railing.' },
      { key: 'D', text: 'Wooden planters are being carried onto the terrace.' },
    ],
    answer: 'B',
    trapType: 'active-vs-passive',
    accent: 'AU',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (B): nhiều chiếc dù che nắng đang ở trạng thái gấp gọn bên cạnh bàn ngoài trời. Ba phương án còn lại đều dùng thì hiện tại tiếp diễn giả tạo (`are tilting`, `are eating`, `are being carried`) cho một sân thượng hoàn toàn không có người.',
    imageUrl: '/images/part1/p1_11.png',
    sceneDescription:
      'Realistic sunny architectural photograph of a modern corporate office building rooftop courtyard with zero people present. On the right side sit four square light-metal cafe tables surrounded by woven patio chairs; each table features a large taupe fabric patio umbrella folded completely shut and strapped closed. Along the perimeter glass safety railing sit long rectangular cedar wooden planters filled with ornamental grasses and low shrubs. On the far elevated left section of the deck, rows of dark blue angled solar panels are permanently bolted to aluminum racking tilted toward the clear blue sky. Clean gray paver stones, sharp late-morning shadows, wide horizontal framing.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-AU-NatashaNeural',
        accent: 'AU',
        text: '(A) Workers are tilting solar panels toward the sun. (B) Several patio umbrellas are closed next to outdoor tables. (C) Employees are eating lunch along the glass railing. (D) Wooden planters are being carried onto the terrace.',
        audioUrl: '/audio/p1/p1_m05.mp3',
      },
    ],
  },
  {
    id: 'p1_m06',
    part: 1,
    pool: 'mock',
    prompt: 'Look at the photograph and choose the statement that best describes what you see.',
    choices: [
      { key: 'A', text: 'One of the colleagues is writing notes on a whiteboard.' },
      { key: 'B', text: 'A framed map is being hung on the brick wall.' },
      { key: 'C', text: 'A group is gathered around a model on a worktable.' },
      { key: 'D', text: 'Some rolled drawings are scattered across the floor.' },
    ],
    answer: 'C',
    trapType: 'object-mismatch',
    accent: 'CA',
    targetSeconds: 15,
    vnExplanation:
      'Đáp án đúng là (C): một nhóm ba đồng nghiệp đang đứng quây quanh mô hình thu nhỏ đặt trên bàn làm việc. (A) sai vì không ai viết lên bảng trắng. (B) sai vì không ai treo tranh/bản đồ lên tường gạch. (D) sai vị trí vì các cuộn bản vẽ được cắm thẳng đứng gọn gàng trong sọt lưới bên cạnh bàn.',
    imageUrl: '/images/part1/p1_12.png',
    sceneDescription:
      'Realistic studio editorial photograph inside a bright contemporary architecture and civil engineering office. Three colleagues—two women and one man in smart-casual attire—stand closely gathered around a large flat light-wood drafting table examining an intricate white 3D-printed architectural scale model of a cable-stayed bridge mounted on a foam board base. The man leans slightly forward pointing gently toward the central bridge tower while both women look intently at the model. Beside the right corner of the table rests a tall square black wire storage bin filled vertically with tightly rolled white blueprint tubes—none scattered on the concrete floor. An exposed brick wall behind them displays a finished framed architectural elevation print hanging level, with no whiteboard in use. Natural north-facing window daylight.',
    audioTurns: [
      {
        speaker: 'Narrator',
        voice: 'en-CA-LiamNeural',
        accent: 'CA',
        text: '(A) One of the colleagues is writing notes on a whiteboard. (B) A framed map is being hung on the brick wall. (C) A group is gathered around a model on a worktable. (D) Some rolled drawings are scattered across the floor.',
        audioUrl: '/audio/p1/p1_m06.mp3',
      },
    ],
  },
];
