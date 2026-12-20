/* 调酒模拟器 - 数据层：杯型 / 技法 / 装饰 / 原料 / 经典配方 / 顾客订单 */
(function (global) {
  'use strict';

  const CS = global.CS = global.CS || {};

  const GLASS_LIST = [
    { id: 'highball', name: '高球杯', capacity: 300, emoji: '🥤', desc: '细长杯身，气泡长饮首选' },
    { id: 'rocks', name: '古典杯', capacity: 250, emoji: '🥃', desc: '矮宽杯身，加冰慢饮' },
    { id: 'martini', name: '马天尼杯', capacity: 180, emoji: '🍸', desc: '倒三角杯身，摇和短饮' },
    { id: 'hurricane', name: '飓风杯', capacity: 350, emoji: '🍹', desc: '曲线杯身，果味长饮' },
    { id: 'shot', name: '子弹杯', capacity: 60, emoji: '🥂', desc: '一口杯，烈酒纯饮' }
  ];

  const METHOD_LIST = [
    { id: 'shake', name: '摇和', emoji: '🫨', dilution: 0.15, desc: '加冰用力摇匀，充分降温并产生融水' },
    { id: 'stir', name: '搅拌', emoji: '🥄', dilution: 0.12, desc: '加冰缓缓搅拌，酒体清澈柔和' },
    { id: 'build', name: '直调', emoji: '🍶', dilution: 0.05, desc: '直接在杯中依次倒入，保留层次与气泡' }
  ];

  const GARNISH_LIST = [
    { id: 'none', name: '无', emoji: '—' },
    { id: 'lemon', name: '柠檬片', emoji: '🍋' },
    { id: 'lime', name: '青柠角', emoji: '🟢' },
    { id: 'mint', name: '薄荷叶', emoji: '🌿' },
    { id: 'cherry', name: '樱桃', emoji: '🍒' },
    { id: 'olive', name: '橄榄', emoji: '🫒' },
    { id: 'orange', name: '橙片', emoji: '🍊' },
    { id: 'salt', name: '盐边', emoji: '🧂' },
    { id: 'sugar', name: '糖边', emoji: '🍬' }
  ];

  const CATEGORY_LIST = [
    { id: 'all', name: '全部' },
    { id: 'base', name: '基酒' },
    { id: 'liqueur', name: '利口酒' },
    { id: 'juice', name: '果汁' },
    { id: 'mixer', name: '汽水' },
    { id: 'extra', name: '糖浆辅料' }
  ];

  /* flavor 分量取值 0~1；strong 由酒精度推导，不在原料中单独配置 */
  const INGREDIENT_LIST = [
    // 基酒
    { id: 'gin', name: '金酒', category: 'base', abv: 40, color: [214, 228, 240], flavor: { sweet: 0, sour: 0, bitter: 0.15, fizzy: 0, fruity: 0.1 }, density: 0.94, desc: '杜松子香气，干爽凛冽' },
    { id: 'vodka', name: '伏特加', category: 'base', abv: 40, color: [232, 238, 245], flavor: { sweet: 0, sour: 0, bitter: 0.05, fizzy: 0, fruity: 0 }, density: 0.94, desc: '纯净无味，百搭基酒' },
    { id: 'rum', name: '白朗姆', category: 'base', abv: 40, color: [240, 234, 216], flavor: { sweet: 0.1, sour: 0, bitter: 0.03, fizzy: 0, fruity: 0.15 }, density: 0.94, desc: '甘蔗清甜，轻盈顺滑' },
    { id: 'tequila', name: '龙舌兰', category: 'base', abv: 38, color: [236, 230, 200], flavor: { sweet: 0.05, sour: 0, bitter: 0.1, fizzy: 0, fruity: 0.1 }, density: 0.94, desc: '植物草本气息，略带辛辣' },
    { id: 'whiskey', name: '威士忌', category: 'base', abv: 40, color: [188, 118, 40], flavor: { sweet: 0.2, sour: 0, bitter: 0.2, fizzy: 0, fruity: 0.1 }, density: 0.94, desc: '橡木桶陈香，醇厚回甘' },
    // 利口酒
    { id: 'triple_sec', name: '橙皮利口酒', category: 'liqueur', abv: 30, color: [245, 200, 90], flavor: { sweet: 0.6, sour: 0, bitter: 0.05, fizzy: 0, fruity: 0.6 }, density: 1.02, desc: '橙皮香甜，圆润柔和' },
    { id: 'campari', name: '金巴利', category: 'liqueur', abv: 25, color: [200, 30, 40], flavor: { sweet: 0.4, sour: 0, bitter: 0.8, fizzy: 0, fruity: 0.3 }, density: 1.02, desc: '鲜红微苦，草本回甘' },
    { id: 'sweet_vermouth', name: '甜味美思', category: 'liqueur', abv: 16, color: [150, 40, 40], flavor: { sweet: 0.5, sour: 0, bitter: 0.4, fizzy: 0, fruity: 0.3 }, density: 1.02, desc: '加香葡萄酒，甜中带苦' },
    // 果汁
    { id: 'lime_juice', name: '青柠汁', category: 'juice', abv: 0, color: [208, 222, 120], flavor: { sweet: 0.05, sour: 0.9, bitter: 0, fizzy: 0, fruity: 0.5 }, density: 1.02, desc: '明亮尖锐的酸香' },
    { id: 'lemon_juice', name: '柠檬汁', category: 'juice', abv: 0, color: [245, 235, 140], flavor: { sweet: 0.05, sour: 0.9, bitter: 0, fizzy: 0, fruity: 0.5 }, density: 1.02, desc: '清香酸爽，提味解腻' },
    { id: 'cranberry', name: '蔓越莓汁', category: 'juice', abv: 0, color: [185, 25, 50], flavor: { sweet: 0.4, sour: 0.6, bitter: 0, fizzy: 0, fruity: 0.8 }, density: 1.03, desc: '宝石红色，酸甜莓果' },
    { id: 'tomato', name: '番茄汁', category: 'juice', abv: 0, color: [200, 45, 30], flavor: { sweet: 0.2, sour: 0.4, bitter: 0.2, fizzy: 0, fruity: 0.3 }, density: 1.03, desc: '浓郁咸鲜，厚重饱满' },
    { id: 'orange_juice', name: '橙汁', category: 'juice', abv: 0, color: [250, 160, 30], flavor: { sweet: 0.6, sour: 0.4, bitter: 0, fizzy: 0, fruity: 0.9 }, density: 1.03, desc: '阳光般的甜橙果香' },
    // 汽水
    { id: 'tonic', name: '汤力水', category: 'mixer', abv: 0, color: [220, 240, 240], flavor: { sweet: 0.2, sour: 0, bitter: 0.4, fizzy: 0.8, fruity: 0 }, density: 1.0, desc: '奎宁微苦，气泡细密' },
    { id: 'soda', name: '苏打水', category: 'mixer', abv: 0, color: [225, 245, 250], flavor: { sweet: 0, sour: 0, bitter: 0, fizzy: 0.9, fruity: 0 }, density: 1.0, desc: '纯粹果酸气泡，清爽解腻' },
    { id: 'cola', name: '可乐', category: 'mixer', abv: 0, color: [64, 32, 18], flavor: { sweet: 0.8, sour: 0, bitter: 0.1, fizzy: 0.7, fruity: 0 }, density: 1.02, desc: '焦糖气泡，甜润带劲' },
    // 糖浆辅料
    { id: 'syrup', name: '糖浆', category: 'extra', abv: 0, color: [245, 245, 235], flavor: { sweet: 0.95, sour: 0, bitter: 0, fizzy: 0, fruity: 0 }, density: 1.12, desc: '调和酸度的甜味基底' },
    { id: 'grenadine', name: '红石榴糖浆', category: 'extra', abv: 0, color: [190, 20, 50], flavor: { sweet: 0.95, sour: 0.05, bitter: 0, fizzy: 0, fruity: 0.6 }, density: 1.15, desc: '浓稠玫红，沉底渐变' },
    { id: 'bitters', name: '苦精', category: 'extra', abv: 44, color: [120, 40, 10], flavor: { sweet: 0, sour: 0, bitter: 0.95, fizzy: 0, fruity: 0 }, density: 1.02, desc: '几滴足矣，草本苦香' }
  ];

  const RECIPE_LIST = [
    {
      id: 'gin_tonic', name: '金汤力', en: 'Gin & Tonic',
      glass: 'highball', method: 'build', ice: true, garnish: 'lime',
      ingredients: [{ id: 'gin', ml: 45 }, { id: 'tonic', ml: 150 }],
      difficulty: 1, baseReward: 50, flavorNote: '清爽、微苦、气泡感十足',
      hint: '直调保留气泡，青柠角提香'
    },
    {
      id: 'screwdriver', name: '螺丝起子', en: 'Screwdriver',
      glass: 'highball', method: 'build', ice: true, garnish: 'orange',
      ingredients: [{ id: 'vodka', ml: 45 }, { id: 'orange_juice', ml: 120 }],
      difficulty: 1, baseReward: 55, flavorNote: '果香饱满、酸甜顺口',
      hint: '伏特加配鲜橙汁，直调最省事'
    },
    {
      id: 'mojito', name: '莫吉托', en: 'Mojito',
      glass: 'highball', method: 'build', ice: true, garnish: 'mint',
      ingredients: [
        { id: 'rum', ml: 45 }, { id: 'lime_juice', ml: 20 },
        { id: 'syrup', ml: 15 }, { id: 'soda', ml: 100 }
      ],
      difficulty: 2, baseReward: 75, flavorNote: '薄荷清凉、酸甜带气泡',
      hint: '最后补苏打水，薄荷叶点缀'
    },
    {
      id: 'tequila_sunrise', name: '龙舌兰日出', en: 'Tequila Sunrise',
      glass: 'hurricane', method: 'build', ice: true, garnish: 'orange',
      ingredients: [
        { id: 'tequila', ml: 45 }, { id: 'orange_juice', ml: 90 },
        { id: 'grenadine', ml: 15 }
      ],
      difficulty: 2, baseReward: 80, flavorNote: '果香浓郁、红橙渐变',
      hint: '红石榴糖浆最后沿杯壁倒入，自然沉底分层'
    },
    {
      id: 'margarita', name: '玛格丽特', en: 'Margarita',
      glass: 'martini', method: 'shake', ice: false, garnish: 'salt',
      ingredients: [
        { id: 'tequila', ml: 45 }, { id: 'triple_sec', ml: 20 },
        { id: 'lime_juice', ml: 20 }
      ],
      difficulty: 2, baseReward: 85, flavorNote: '酸爽柑橘，盐边点睛',
      hint: '加冰摇和后滤入马天尼杯，杯口抹盐边'
    },
    {
      id: 'cosmopolitan', name: '大都会', en: 'Cosmopolitan',
      glass: 'martini', method: 'shake', ice: false, garnish: 'lime',
      ingredients: [
        { id: 'vodka', ml: 40 }, { id: 'triple_sec', ml: 15 },
        { id: 'cranberry', ml: 30 }, { id: 'lime_juice', ml: 15 }
      ],
      difficulty: 3, baseReward: 105, flavorNote: '莓果酸甜，优雅粉红',
      hint: '摇和滤冰，青柠角装饰'
    },
    {
      id: 'old_fashioned', name: '古典鸡尾酒', en: 'Old Fashioned',
      glass: 'rocks', method: 'stir', ice: true, garnish: 'orange',
      ingredients: [
        { id: 'whiskey', ml: 45 }, { id: 'syrup', ml: 10 },
        { id: 'bitters', ml: 2 }
      ],
      difficulty: 3, baseReward: 105, flavorNote: '醇厚微甜，苦香悠长',
      hint: '搅拌融合，大冰块与橙片是灵魂'
    },
    {
      id: 'negroni', name: '内格罗尼', en: 'Negroni',
      glass: 'rocks', method: 'stir', ice: true, garnish: 'orange',
      ingredients: [
        { id: 'gin', ml: 30 }, { id: 'campari', ml: 30 },
        { id: 'sweet_vermouth', ml: 30 }
      ],
      difficulty: 3, baseReward: 110, flavorNote: '苦甜平衡，层次深邃',
      hint: '等比例三合一，搅拌不要摇'
    },
    {
      id: 'bloody_mary', name: '血腥玛丽', en: 'Bloody Mary',
      glass: 'highball', method: 'stir', ice: true, garnish: 'lemon',
      ingredients: [
        { id: 'vodka', ml: 45 }, { id: 'tomato', ml: 90 },
        { id: 'lemon_juice', ml: 15 }
      ],
      difficulty: 3, baseReward: 110, flavorNote: '咸鲜酸辣，浓稠饱满',
      hint: '搅拌让风味融合，柠檬片提鲜'
    },
    {
      id: 'long_island', name: '长岛冰茶', en: 'Long Island Iced Tea',
      glass: 'highball', method: 'shake', ice: true, garnish: 'lemon',
      ingredients: [
        { id: 'vodka', ml: 15 }, { id: 'gin', ml: 15 }, { id: 'rum', ml: 15 },
        { id: 'tequila', ml: 15 }, { id: 'triple_sec', ml: 15 },
        { id: 'lemon_juice', ml: 20 }, { id: 'syrup', ml: 15 }, { id: 'cola', ml: 30 }
      ],
      difficulty: 4, baseReward: 140, flavorNote: '五种基酒，可乐伪装，后劲十足',
      hint: '摇和后倒入高球杯，可乐补满上色'
    }
  ];

  /* 顾客订单：recipe 型还原经典配方；vibe 型按风味需求自由发挥 */
  const ORDER_LIST = [
    {
      id: 'order_1', type: 'recipe', recipeId: 'gin_tonic',
      customer: { name: '下班的白领', avatar: '🧑‍💼' },
      line: '忙了一天，来一杯清爽的金汤力，谢谢！'
    },
    {
      id: 'order_2', type: 'recipe', recipeId: 'screwdriver',
      customer: { name: '晨练完的大叔', avatar: '🧔' },
      line: '老规矩，螺丝起子，果味足一点。'
    },
    {
      id: 'order_3', type: 'recipe', recipeId: 'mojito',
      customer: { name: '海边游客', avatar: '🧑‍🦱' },
      line: '来杯莫吉托！要薄荷清凉、气泡足足的那种。'
    },
    {
      id: 'order_4', type: 'recipe', recipeId: 'tequila_sunrise',
      customer: { name: '看日出的背包客', avatar: '🎒' },
      line: '龙舌兰日出，请给我一杯有渐变分层、颜值高的！'
    },
    {
      id: 'order_5', type: 'recipe', recipeId: 'margarita',
      customer: { name: '派对女孩', avatar: '👩' },
      line: '玛格丽特！盐边千万别忘了~'
    },
    {
      id: 'order_6', type: 'vibe',
      customer: { name: '健身达人', avatar: '🏃' },
      title: '清爽气泡长饮',
      line: '来一杯低度、清爽、带气泡的长饮，甜度别太高！',
      brief: '低酒精度 · 气泡感足 · 不甜腻 · 容量适中',
      glassHint: '推荐使用高球杯或飓风杯',
      difficulty: 2, baseReward: 90,
      criteria: [
        { key: 'abv', label: '酒精度', min: 4, max: 12, unit: '%' },
        { key: 'fizzy', label: '气泡感', min: 45, max: 100 },
        { key: 'sweet', label: '甜度', min: 0, max: 45 },
        { key: 'volume', label: '容量', min: 150, max: 300, unit: 'ml' }
      ]
    },
    {
      id: 'order_7', type: 'recipe', recipeId: 'cosmopolitan',
      customer: { name: '都市丽人', avatar: '💁‍♀️' },
      line: '大都会，粉粉的又酸甜，今晚拍照就靠它了。'
    },
    {
      id: 'order_8', type: 'recipe', recipeId: 'old_fashioned',
      customer: { name: '复古爱好者', avatar: '🕶️' },
      line: '古典鸡尾酒，经典永不过时，别摇，搅拌就好。'
    },
    {
      id: 'order_9', type: 'recipe', recipeId: 'negroni',
      customer: { name: '沉稳的老绅士', avatar: '👴' },
      line: '内格罗尼，搅拌，不要摇。苦一点才有味道。'
    },
    {
      id: 'order_10', type: 'recipe', recipeId: 'bloody_mary',
      customer: { name: '宿醉的作家', avatar: '🧑‍🎤' },
      line: '血腥玛丽，救救我……咸鲜一点。'
    },
    {
      id: 'order_11', type: 'recipe', recipeId: 'long_island',
      customer: { name: '豪爽的老友', avatar: '🧑‍🍳' },
      line: '长岛冰茶！看着像茶，后劲要够大！'
    },
    {
      id: 'order_12', type: 'vibe',
      customer: { name: '生日主角', avatar: '🎂' },
      title: '果香酸甜特调',
      line: '今天我生日！想要一杯果香浓郁、酸甜平衡、颜值高的特调，酒精度适中就好。',
      brief: '果香浓郁 · 酸甜平衡 · 颜值与酒精度兼顾',
      glassHint: '推荐使用飓风杯或高球杯',
      difficulty: 3, baseReward: 130,
      criteria: [
        { key: 'abv', label: '酒精度', min: 6, max: 20, unit: '%' },
        { key: 'fruity', label: '果香', min: 50, max: 100 },
        { key: 'sweet', label: '甜度', min: 30, max: 85 },
        { key: 'sour', label: '酸度', min: 20, max: 75 },
        { key: 'volume', label: '容量', min: 100, max: 320, unit: 'ml' }
      ]
    }
  ];

  function indexBy(list, key) {
    const map = {};
    list.forEach(function (item) { map[item[key || 'id']] = item; });
    return map;
  }

  CS.GLASS_LIST = GLASS_LIST;
  CS.METHOD_LIST = METHOD_LIST;
  CS.GARNISH_LIST = GARNISH_LIST;
  CS.CATEGORY_LIST = CATEGORY_LIST;
  CS.INGREDIENT_LIST = INGREDIENT_LIST;
  CS.RECIPE_LIST = RECIPE_LIST;
  CS.ORDER_LIST = ORDER_LIST;

  CS.GLASS_BY_ID = indexBy(GLASS_LIST);
  CS.METHOD_BY_ID = indexBy(METHOD_LIST);
  CS.GARNISH_BY_ID = indexBy(GARNISH_LIST);
  CS.INGREDIENT_BY_ID = indexBy(INGREDIENT_LIST);
  CS.RECIPE_BY_ID = indexBy(RECIPE_LIST);
  CS.ORDER_BY_ID = indexBy(ORDER_LIST);

  CS.getRecipeById = function (id) { return CS.RECIPE_BY_ID[id] || null; };
  CS.getIngredientById = function (id) { return CS.INGREDIENT_BY_ID[id] || null; };
})(window);
