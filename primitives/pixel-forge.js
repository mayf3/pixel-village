/*
 * Pixel Forge (像素捏脸 + 家具/桌子捏造工坊)
 * Renders crisp binary-alpha (alpha in {0, 255}) 16-bit storybook-ink pixel sprites
 * and 2.5D props directly in browser Canvas, ready to save into Character & Prop Repositories.
 */
(function (global) {
  'use strict';

  const INK = '#261a14';

  const AVATAR_OPTIONS = {
    skins: [
      { id: 'ivory', label: '象牙白', base: '#fde1c8', shade: '#dfb492' },
      { id: 'peach', label: '暖杏色', base: '#f5cfa8', shade: '#d4a175' },
      { id: 'wheat', label: '小麦色', base: '#e2b07e', shade: '#b98352' },
      { id: 'tan',   label: '古铜色', base: '#c48b5c', shade: '#986339' },
      { id: 'rose',  label: '元气粉', base: '#ffd9cf', shade: '#e2a99c' }
    ],
    hairStyles: [
      { id: 'ponytail', label: '侠客高马尾' },
      { id: 'bun',      label: '丸子头' },
      { id: 'short',    label: '利落短发' },
      { id: 'twintail', label: '双马尾' },
      { id: 'scholar',  label: '书生束发' },
      { id: 'strawhat', label: '草帽游侠' }
    ],
    hairColors: [
      { id: 'ink',    label: '墨黑', base: '#30282a', hi: '#55484c' },
      { id: 'chest',  label: '栗棕', base: '#6f452d', hi: '#9c6747' },
      { id: 'amber',  label: '金棕', base: '#b97c35', hi: '#e2a957' },
      { id: 'crimson',label: '酒红', base: '#8e323c', hi: '#be505c' },
      { id: 'teal',   label: '青黛', base: '#2b5e68', hi: '#4b8a96' },
      { id: 'silver', label: '银白', base: '#c5ccd6', hi: '#eef2f7' },
      { id: 'sakura', label: '桃粉', base: '#d97896', hi: '#f4a8be' },
      { id: 'indigo', label: '靛蓝', base: '#34447a', hi: '#5a70b4' }
    ],
    outfits: [
      { id: 'innkeeper', label: '客栈伙计' },
      { id: 'swordsman', label: '江湖剑客' },
      { id: 'farmer',    label: '田园农夫' },
      { id: 'coder',     label: '程序猿格子衫' },
      { id: 'alchemist', label: '炼金道袍' },
      { id: 'boss',      label: '红衣掌柜' }
    ],
    outfitColors: [
      { id: 'vermilion', label: '朱砂红', base: '#c44d3c', trim: '#f2c16b' },
      { id: 'indigo',    label: '青衫蓝', base: '#3d6b99', trim: '#dce8f5' },
      { id: 'jade',      label: '松石绿', base: '#3e8462', trim: '#d9efc8' },
      { id: 'ochre',     label: '暖茶褐', base: '#9b6b43', trim: '#f0d8a8' },
      { id: 'plum',      label: '暮紫袍', base: '#6c4982', trim: '#e8c4f2' },
      { id: 'charcoal',  label: '玄铁灰', base: '#464d59', trim: '#e2a957' }
    ],
    faceAccs: [
      { id: 'none',    label: '无配饰' },
      { id: 'glasses', label: '圆框眼镜' },
      { id: 'shades',  label: '酷炫墨镜' },
      { id: 'blush',   label: '元气腮红' },
      { id: 'beard',   label: '掌柜小胡' },
      { id: 'headband',label: '红布额带' }
    ],
    heldItems: [
      { id: 'none',   label: '空手' },
      { id: 'sword',  label: '木剑' },
      { id: 'fan',    label: '折扇' },
      { id: 'wok',    label: '大锅铲' },
      { id: 'laptop', label: '笔记本' },
      { id: 'tea',    label: '热茶杯' }
    ]
  };

  const PROP_OPTIONS = {
    baseTypes: [
      { id: 'round_table', label: '圆木茶桌', rx: 34, ry: 17 },
      { id: 'long_table',  label: '方木长桌', rx: 40, ry: 16 },
      { id: 'stall',       label: '市集木摊', rx: 42, ry: 18 },
      { id: 'stone_table', label: '青石圆桌', rx: 32, ry: 16 },
      { id: 'lantern_post',label: '灯笼立柱', rx: 16, ry: 10 },
      { id: 'planter',     label: '种植花箱', rx: 34, ry: 15 }
    ],
    materials: [
      { id: 'cedar',   label: '暖杉木', top: '#c4864b', side: '#8d572c', dark: '#5e361a' },
      { id: 'rosewood',label: '红花梨', top: '#9c4c3a', side: '#6d2e23', dark: '#461a14' },
      { id: 'bamboo',  label: '竹青木', top: '#79a868', side: '#4f7a44', dark: '#2f4e29' },
      { id: 'stone',   label: '青石砖', top: '#9ea8b2', side: '#727c87', dark: '#48505a' },
      { id: 'lacquer', label: '黑漆金', top: '#433d42', side: '#2b262a', dark: '#1a1619' }
    ],
    topItems: [
      { id: 'none',    label: '空桌面' },
      { id: 'tea',     label: '功夫茶具' },
      { id: 'wine',    label: '女儿红酒坛' },
      { id: 'laptop',  label: '笔记本电脑' },
      { id: 'abacus',  label: '算盘账本' },
      { id: 'vase',    label: '青花瓷花瓶' },
      { id: 'alchemy', label: '炼金烧瓶' }
    ],
    decors: [
      { id: 'none',    label: '简洁原味' },
      { id: 'cloth',   label: '红绸桌布' },
      { id: 'lantern', label: '小暖灯笼' },
      { id: 'petals',  label: '散落桃花' },
      { id: 'banner',  label: '开源小旗' }
    ]
  };

  function makeGrid(w, h) {
    const grid = new Array(h);
    for (let y = 0; y < h; y++) grid[y] = new Array(w).fill(null);
    return grid;
  }

  function px(grid, x, y, color) {
    const xi = Math.round(x), yi = Math.round(y);
    if (yi >= 0 && yi < grid.length && xi >= 0 && xi < grid[0].length) {
      grid[yi][xi] = color;
    }
  }

  function rect(grid, x, y, w, h, color) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) px(grid, x + i, y + j, color);
    }
  }

  function ellipse(grid, cx, cy, rx, ry, color) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) px(grid, x, y, color);
      }
    }
  }

  function addOutline(grid, outlineColor) {
    const h = grid.length, w = grid[0].length;
    const copy = grid.map((r) => r.slice());
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (copy[y][x] !== null) continue;
        const n = (y > 0 && copy[y - 1][x]) ||
                  (y < h - 1 && copy[y + 1][x]) ||
                  (x > 0 && copy[y][x - 1]) ||
                  (x < w - 1 && copy[y][x + 1]);
        if (n) grid[y][x] = outlineColor;
      }
    }
  }

  function gridToDataURL(grid, scale) {
    const h = grid.length, w = grid[0].length;
    const c = document.createElement('canvas');
    c.width = w * scale;
    c.height = h * scale;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!grid[y][x]) continue;
        ctx.fillStyle = grid[y][x];
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    return c.toDataURL('image/png');
  }

  function pick(list, id) {
    return list.find((x) => x.id === id) || list[0];
  }

  // PV-01 frame system (pixel-village BACKLOG PV-01, pure-forge scope):
  // poses parameterize legs/arms/torso bob so renderAvatarFrames can emit a
  // 2-frame idle loop and a 4-frame walk cycle. All pixels stay fully opaque
  // or fully transparent (binary alpha) — every fill is an integer rect on
  // the logical grid; no antialiasing is ever introduced.
  const FRAME_POSES = {
    idle: ['idle0', 'idle1'],
    walk: ['walk0', 'walk1', 'walk2', 'walk3']
  };

  // Per-pose deltas: leg swing (dx), arm swing (dx), torso bob (dy).
  const POSE_DELTAS = {
    idle0: { legL: 0, legR: 0, arm: 0, bob: 0 },
    idle1: { legL: 0, legR: 0, arm: 0, bob: -1 },
    walk0: { legL: -1, legR: 0, arm: 1, bob: 0 },
    walk1: { legL: 0, legR: 0, arm: 0, bob: -1 },
    walk2: { legL: 0, legR: 1, arm: -1, bob: 0 },
    walk3: { legL: 0, legR: 0, arm: 0, bob: -1 }
  };

  // Render crisp 21x34 logical pixel grid scaled x2 -> 42x68 (matches existing sprites!)
  function renderAvatar(recipe) {
    return renderAvatarFromGrid(renderAvatarGrid(recipe, 'idle0'), 'idle0');
  }

  // Build the 21x34 logical grid for one animation pose. `pose` shifts legs,
  // arms and torso by whole pixels only — never scales or blends, so alpha
  // stays strictly binary.
  function renderAvatarGrid(recipe, pose) {
    const d = POSE_DELTAS[pose] || POSE_DELTAS.idle0;
    const r = Object.assign({
      skin: 'ivory',
      hairStyle: 'ponytail',
      hairColor: 'ink',
      outfit: 'innkeeper',
      outfitColor: 'vermilion',
      faceAcc: 'none',
      heldItem: 'none'
    }, recipe || {});

    const skin = pick(AVATAR_OPTIONS.skins, r.skin);
    const hair = pick(AVATAR_OPTIONS.hairColors, r.hairColor);
    const outfit = pick(AVATAR_OPTIONS.outfitColors, r.outfitColor);
    const g = makeGrid(21, 34);

    // Back hair / ponytail
    if (r.hairStyle === 'ponytail') {
      rect(g, 9, 2, 3, 4, hair.base);
      rect(g, 11, 3, 3, 6, hair.base);
      px(g, 10, 3, outfit.trim);
    } else if (r.hairStyle === 'twintail') {
      rect(g, 4, 8, 3, 8, hair.base);
      rect(g, 14, 8, 3, 8, hair.base);
      px(g, 5, 9, hair.hi);
      px(g, 15, 9, hair.hi);
    }

    // Boots & legs (walk poses swing whole pixels; contact foot stays planted)
    rect(g, 7 + d.legL, 29, 3, 3, '#3c2a21');
    rect(g, 11 + d.legR, 29, 3, 3, '#3c2a21');
    rect(g, 7 + d.legL, 25, 3, 4, '#3b4252');
    rect(g, 11 + d.legR, 25, 3, 4, '#3b4252');

    // Torso / Outfit (idle/walk bob shifts the whole upper body 1px)
    rect(g, 6, 17 + d.bob, 9, 9, outfit.base);
    rect(g, 5 + d.arm, 18 + d.bob, 2, 6, outfit.base); // left sleeve
    rect(g, 14 - d.arm, 18 + d.bob, 2, 6, outfit.base); // right sleeve
    rect(g, 5 + d.arm, 24 + d.bob, 2, 2, skin.base); // left hand
    rect(g, 14 - d.arm, 24 + d.bob, 2, 2, skin.base); // right hand

    // Outfit details (bob-aware)
    if (r.outfit === 'innkeeper') {
      rect(g, 7, 21 + d.bob, 7, 5, '#f2eadc'); // apron
      rect(g, 6, 20 + d.bob, 9, 1, outfit.trim);
    } else if (r.outfit === 'swordsman') {
      for (let i = 0; i < 6; i++) px(g, 7 + i, 18 + i, outfit.trim);
      rect(g, 6, 22, 9, 1, '#3b2419');
      px(g, 10, 22, '#f2c16b');
    } else if (r.outfit === 'farmer') {
      rect(g, 7, 18, 1, 7, '#4a6b8c');
      rect(g, 13, 18, 1, 7, '#4a6b8c');
      rect(g, 7, 22, 7, 4, '#4a6b8c');
    } else if (r.outfit === 'coder') {
      for (let y = 18; y <= 24; y += 2) {
        for (let x = 7; x <= 13; x += 2) px(g, x, y, outfit.trim);
      }
    } else if (r.outfit === 'alchemist') {
      rect(g, 9, 17, 3, 9, outfit.trim);
      rect(g, 6, 22, 9, 1, '#d9a441');
    } else if (r.outfit === 'boss') {
      rect(g, 9, 17, 3, 9, '#f2c16b');
      rect(g, 6, 21, 9, 2, '#6b1d1d');
      px(g, 10, 21, '#ffe082');
    }

    // Head
    rect(g, 6, 7, 9, 9, skin.base);
    rect(g, 6, 14, 9, 2, skin.shade);
    rect(g, 7, 16, 7, 1, skin.shade);

    // Eyes
    px(g, 8, 12, INK); px(g, 8, 13, INK);
    px(g, 12, 12, INK); px(g, 12, 13, INK);

    // Face accessories
    if (r.faceAcc === 'glasses') {
      rect(g, 7, 11, 3, 3, '#2d3748'); px(g, 8, 12, '#cde8ff');
      rect(g, 11, 11, 3, 3, '#2d3748'); px(g, 12, 12, '#cde8ff');
      px(g, 10, 12, '#2d3748');
    } else if (r.faceAcc === 'shades') {
      rect(g, 7, 11, 3, 2, '#14181f');
      rect(g, 11, 11, 3, 2, '#14181f');
      px(g, 10, 11, '#14181f');
      px(g, 7, 11, '#6bd4ff'); px(g, 11, 11, '#6bd4ff');
    } else if (r.faceAcc === 'blush') {
      px(g, 7, 14, '#f48ca0'); px(g, 13, 14, '#f48ca0');
    } else if (r.faceAcc === 'beard') {
      rect(g, 8, 15, 5, 2, hair.base);
    }

    // Front hair & hats
    if (r.hairStyle === 'strawhat') {
      rect(g, 3, 6, 15, 2, '#e2b866');
      rect(g, 6, 4, 9, 2, '#e2b866');
      rect(g, 6, 6, 9, 1, '#c44d3c');
      rect(g, 6, 8, 9, 2, hair.base);
    } else {
      rect(g, 6, 6, 9, 3, hair.base);
      rect(g, 5, 8, 2, 4, hair.base);
      rect(g, 14, 8, 2, 4, hair.base);
      rect(g, 7, 7, 5, 1, hair.hi);
      if (r.hairStyle === 'bun') {
        rect(g, 8, 3, 5, 3, hair.base);
        px(g, 9, 4, hair.hi);
        rect(g, 8, 5, 5, 1, outfit.trim);
      } else if (r.hairStyle === 'scholar') {
        rect(g, 8, 3, 5, 3, '#2b3240');
        rect(g, 7, 5, 7, 1, '#e8c468');
      }
    }

    if (r.faceAcc === 'headband') {
      rect(g, 6, 9, 9, 1, '#d9483b');
      px(g, 15, 10, '#d9483b'); px(g, 16, 11, '#d9483b');
    }

    // Held items (right side)
    if (r.heldItem === 'sword') {
      for (let i = 0; i < 8; i++) px(g, 16 + Math.floor(i / 3), 16 + i, '#d8e2ec');
      rect(g, 15, 23, 4, 1, '#d9a441');
      rect(g, 16, 24, 2, 2, '#6b3e26');
    } else if (r.heldItem === 'fan') {
      rect(g, 15, 20, 4, 3, '#f7ecd4');
      rect(g, 16, 21, 2, 1, '#c44d3c');
      px(g, 16, 23, '#8d572c');
    } else if (r.heldItem === 'wok') {
      rect(g, 16, 19, 1, 6, '#8d572c');
      rect(g, 15, 17, 3, 2, '#8b96a3');
    } else if (r.heldItem === 'laptop') {
      rect(g, 14, 21, 5, 3, '#c8d2dc');
      rect(g, 15, 21, 3, 2, '#5cc8ff');
    } else if (r.heldItem === 'tea') {
      rect(g, 15, 22, 3, 3, '#f2e8d5');
      px(g, 16, 22, '#6ba368');
      px(g, 16, 20, '#ffffff');
    }

    // PV-01 warm-shadow alignment with the 4 initial villagers: a single
    // warm ground-shade row under the head/jaw and a soft cheek highlight,
    // both solid fills (binary alpha preserved).
    px(g, 7, 15, '#e8c9a0');
    px(g, 13, 15, '#e8c9a0');

    addOutline(g, INK);
    return {
      dataUrl: gridToDataURL(g, 2),
      width: 42,
      height: 68,
      frameIndex: 0,
      pose: pose,
      recipe: r
    };
  }

  // Internal: renderAvatar original body moved here — wraps a logical grid
  // into the standard frame object.
  function renderAvatarFromGrid(g, pose) {
    const r = { pose: pose };
    return {
      dataUrl: gridToDataURL(g, 2),
      width: 42,
      height: 68,
      frameIndex: 0,
      pose: pose,
      recipe: r
    };
  }

  // PV-01 frame table: emit the full pose cycle for 'idle' (2 frames) or
  // 'walk' (4 frames). Pure-forge export — index.html integration is a
  // separate slice per BACKLOG PV-01.
  function renderAvatarFrames(recipe, kind) {
    const poses = FRAME_POSES[kind === 'idle' ? 'idle' : 'walk'];
    return poses.map((pose, i) => {
      const frame = renderAvatarFromGrid(renderAvatarGrid(recipe, pose), pose);
      frame.frameIndex = i;
      frame.pose = pose;
      frame.kind = FRAME_POSES.idle.indexOf(pose) !== -1 ? 'idle' : 'walk';
      return frame;
    });
  }

  // Render crisp 32x32 logical pixel grid scaled x3 -> 96x96 2.5D Prop!
  function renderProp(recipe) {
    const r = Object.assign({
      baseType: 'round_table',
      material: 'cedar',
      topItem: 'tea',
      decor: 'none'
    }, recipe || {});

    const baseMeta = pick(PROP_OPTIONS.baseTypes, r.baseType);
    const mat = pick(PROP_OPTIONS.materials, r.material);
    const g = makeGrid(32, 32);

    if (r.baseType === 'round_table' || r.baseType === 'stone_table') {
      const m = r.baseType === 'stone_table' ? pick(PROP_OPTIONS.materials, 'stone') : mat;
      // Legs / pedestal
      rect(g, 12, 20, 8, 7, m.dark);
      rect(g, 10, 25, 12, 3, m.side);
      // Side rim
      ellipse(g, 16, 17, 11, 6, m.side);
      // Top surface
      ellipse(g, 16, 15, 11, 5.5, m.top);
      if (r.decor === 'cloth') {
        ellipse(g, 16, 15, 7, 3.5, '#c44d3c');
        rect(g, 13, 18, 6, 4, '#a63829');
        rect(g, 14, 21, 4, 1, '#f2c16b');
      }
    } else if (r.baseType === 'long_table') {
      // 4 legs
      rect(g, 6, 18, 2, 10, mat.dark);
      rect(g, 24, 18, 2, 10, mat.dark);
      rect(g, 9, 19, 2, 7, mat.dark);
      rect(g, 21, 19, 2, 7, mat.dark);
      // Tabletop
      rect(g, 4, 15, 24, 4, mat.side);
      rect(g, 4, 11, 24, 5, mat.top);
      if (r.decor === 'cloth') {
        rect(g, 9, 11, 14, 6, '#c44d3c');
        rect(g, 10, 17, 12, 3, '#a63829');
        rect(g, 10, 19, 12, 1, '#f2c16b');
      }
    } else if (r.baseType === 'stall') {
      // Canopy pillars
      rect(g, 5, 7, 2, 21, mat.dark);
      rect(g, 25, 7, 2, 21, mat.dark);
      // Counter
      rect(g, 5, 19, 22, 8, mat.side);
      rect(g, 4, 16, 24, 4, mat.top);
      // Awning roof
      rect(g, 3, 5, 26, 4, '#c44d3c');
      for (let x = 5; x < 28; x += 4) rect(g, x, 5, 2, 4, '#f5ebd6');
      rect(g, 3, 9, 26, 1, '#8c2c20');
    } else if (r.baseType === 'lantern_post') {
      rect(g, 14, 8, 3, 20, mat.dark);
      rect(g, 12, 26, 7, 3, '#7b848e');
      rect(g, 14, 8, 9, 2, mat.side);
      // Glowing lantern
      rect(g, 19, 11, 5, 6, '#e5543c');
      rect(g, 20, 12, 3, 4, '#ffd97d');
      rect(g, 20, 10, 3, 1, '#3b2419');
      rect(g, 20, 17, 3, 1, '#3b2419');
      px(g, 21, 18, '#e5543c');
    } else if (r.baseType === 'planter') {
      rect(g, 5, 16, 22, 10, mat.side);
      rect(g, 6, 14, 20, 4, '#6b472b'); // soil
      rect(g, 5, 19, 22, 1, mat.dark);
      // Sprouts & flowers
      for (let x = 8; x <= 22; x += 4) {
        rect(g, x, 11, 2, 4, '#5ba85a');
        px(g, x, 10, '#f498b4');
        px(g, x + 1, 12, '#7fd172');
      }
    }

    // Tabletop items (skip for lantern_post & planter)
    if (r.baseType !== 'lantern_post' && r.baseType !== 'planter') {
      const ty = r.baseType === 'long_table' ? 12 : (r.baseType === 'stall' ? 15 : 13);
      if (r.topItem === 'tea') {
        rect(g, 13, ty - 2, 5, 4, '#d9e3d8');
        rect(g, 14, ty - 3, 3, 1, '#6b8e78');
        rect(g, 19, ty, 2, 2, '#f5ebd6');
        rect(g, 10, ty, 2, 2, '#f5ebd6');
      } else if (r.topItem === 'wine') {
        rect(g, 12, ty - 4, 5, 6, '#b8683a');
        rect(g, 13, ty - 5, 3, 2, '#c44d3c');
        rect(g, 19, ty - 1, 3, 3, '#e8d9be');
      } else if (r.topItem === 'laptop') {
        rect(g, 11, ty - 4, 8, 5, '#cfd8e3');
        rect(g, 12, ty - 3, 6, 3, '#58c4ff');
        rect(g, 10, ty + 1, 10, 2, '#8d99a8');
      } else if (r.topItem === 'abacus') {
        rect(g, 10, ty - 2, 7, 4, '#6e3f20');
        rect(g, 11, ty - 1, 5, 2, '#f2c16b');
        rect(g, 18, ty - 1, 5, 4, '#f5ebd6');
      } else if (r.topItem === 'vase') {
        rect(g, 14, ty - 4, 4, 5, '#edf4fa');
        rect(g, 15, ty - 3, 2, 3, '#4176b5');
        px(g, 15, ty - 6, '#f48ca0'); px(g, 17, ty - 5, '#68b865');
      } else if (r.topItem === 'alchemy') {
        rect(g, 12, ty - 3, 4, 4, '#56d89e');
        rect(g, 13, ty - 5, 2, 2, '#c8f5e0');
        rect(g, 18, ty - 2, 4, 3, '#a970ff');
      }
    }

    // Extra decorations
    if (r.decor === 'lantern' && r.baseType !== 'lantern_post') {
      rect(g, 23, 10, 4, 5, '#e5543c');
      rect(g, 24, 11, 2, 3, '#ffe082');
    } else if (r.decor === 'petals') {
      px(g, 8, 15, '#f8a8c0'); px(g, 22, 16, '#f8a8c0');
      px(g, 14, 24, '#f8a8c0'); px(g, 20, 25, '#f8a8c0');
    } else if (r.decor === 'banner') {
      rect(g, 6, 4, 1, 10, '#6e3f20');
      rect(g, 7, 4, 6, 4, '#e8a33d');
      rect(g, 8, 5, 4, 2, '#fff3d1');
    }

    addOutline(g, INK);
    return {
      dataUrl: gridToDataURL(g, 3),
      width: 96,
      height: 96,
      rx: baseMeta.rx,
      ry: baseMeta.ry,
      recipe: r
    };
  }

  global.PixelForge = {
    AVATAR_OPTIONS,
    PROP_OPTIONS,
    renderAvatar,
    renderAvatarFrames,
    FRAME_POSES,
    renderProp
  };
})(window);
