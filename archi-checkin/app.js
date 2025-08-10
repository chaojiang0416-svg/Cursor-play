/* ArchiCheckin Demo App (frontend only) */

const AppState = {
  map: null,
  userMarker: null,
  buildings: [],
  buildingMarkers: [],
  userPosition: null,
  mediaStream: null,
};

const SELECTORS = {
  tabs: () => document.querySelectorAll('.tab-button'),
  sections: () => document.querySelectorAll('.tab-section'),
  mapEl: () => document.getElementById('map'),
  mapHint: () => document.getElementById('mapHint'),
  locateMeBtn: () => document.getElementById('locateMeBtn'),
  nearbyCheckinBtn: () => document.getElementById('nearbyCheckinBtn'),
  startCameraBtn: () => document.getElementById('startCameraBtn'),
  captureBtn: () => document.getElementById('captureBtn'),
  fileInput: () => document.getElementById('fileInput'),
  video: () => document.getElementById('video'),
  canvas: () => document.getElementById('canvas'),
  cameraHint: () => document.getElementById('cameraHint'),
  // collection
  totalCheckins: () => document.getElementById('totalCheckins'),
  citiesCount: () => document.getElementById('citiesCount'),
  countriesCount: () => document.getElementById('countriesCount'),
  cardsGrid: () => document.getElementById('cardsGrid'),
  achievements: () => document.getElementById('achievements'),
};

function switchTab(targetSelector) {
  SELECTORS.tabs().forEach((btn) => btn.classList.remove('active'));
  SELECTORS.sections().forEach((sec) => sec.classList.remove('active'));
  const btn = Array.from(SELECTORS.tabs()).find((b) => b.dataset.target === targetSelector);
  if (btn) btn.classList.add('active');
  const section = document.querySelector(targetSelector);
  if (section) section.classList.add('active');
}

function initTabs() {
  SELECTORS.tabs().forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.target));
  });
}

function initMap() {
  AppState.map = L.map('map');
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(AppState.map);
  AppState.map.setView([0, 0], 2);
}

async function loadBuildings() {
  try {
    const res = await fetch('./data/buildings.json');
    const data = await res.json();
    AppState.buildings = data;
    renderBuildingMarkers();
  } catch (err) {
    console.error('Failed to load buildings.json', err);
  }
}

function renderBuildingMarkers() {
  AppState.buildingMarkers.forEach((m) => m.remove());
  AppState.buildingMarkers = [];
  AppState.buildings.forEach((b) => {
    const marker = L.marker([b.lat, b.lng]).addTo(AppState.map);
    marker.bindPopup(`<strong>${b.name}</strong><br/>${b.city}, ${b.country}<br/><button data-building-id="${b.id}" class="popup-checkin">到此打卡</button>`);
    marker.on('popupopen', () => {
      const btn = document.querySelector('.leaflet-popup .popup-checkin');
      if (btn) {
        btn.addEventListener('click', () => startCheckinFlow(b));
      }
    });
    AppState.buildingMarkers.push(marker);
  });
}

function locateMe() {
  if (!navigator.geolocation) {
    SELECTORS.mapHint().textContent = '当前浏览器不支持地理定位。';
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      AppState.userPosition = { lat: latitude, lng: longitude };
      if (!AppState.userMarker) {
        AppState.userMarker = L.marker([latitude, longitude], { title: '我' }).addTo(AppState.map);
      } else {
        AppState.userMarker.setLatLng([latitude, longitude]);
      }
      AppState.map.setView([latitude, longitude], 14);
      SELECTORS.mapHint().textContent = `已定位到当前位置 (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`;
    },
    (err) => {
      SELECTORS.mapHint().textContent = `定位失败：${err.message}`;
    }
  );
}

function computeDistanceMeters(a, b) {
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function findNearestBuilding(position) {
  if (!position || AppState.buildings.length === 0) return null;
  let best = null;
  for (const b of AppState.buildings) {
    const d = computeDistanceMeters(position, { lat: b.lat, lng: b.lng });
    if (!best || d < best.distance) {
      best = { building: b, distance: d };
    }
  }
  return best;
}

function initNearbyCheckin() {
  SELECTORS.nearbyCheckinBtn().addEventListener('click', () => {
    if (!AppState.userPosition) {
      SELECTORS.mapHint().textContent = '请先点击“定位到我”。';
      return;
    }
    const nearest = findNearestBuilding(AppState.userPosition);
    if (!nearest) {
      SELECTORS.mapHint().textContent = '附近暂无可打卡建筑。';
      return;
    }
    const { building, distance } = nearest;
    if (distance <= building.radius_m) {
      startCheckinFlow(building);
    } else {
      SELECTORS.mapHint().textContent = `最近建筑：${building.name}，距离约 ${distance.toFixed(0)} 米（需进入 ${building.radius_m} 米范围）`;
    }
  });
}

function initCamera() {
  SELECTORS.startCameraBtn().addEventListener('click', async () => {
    try {
      AppState.mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      SELECTORS.video().srcObject = AppState.mediaStream;
      SELECTORS.captureBtn().disabled = false;
    } catch (err) {
      SELECTORS.cameraHint().textContent = `无法开启相机：${err.message}。可改用“上传照片”。`;
    }
  });

  SELECTORS.captureBtn().addEventListener('click', async () => {
    if (!AppState.mediaStream) {
      SELECTORS.cameraHint().textContent = '请先开启相机或上传照片。';
      return;
    }
    const building = inferCurrentTargetBuilding();
    if (!building) {
      alert('未找到附近可打卡建筑，请先在地图页靠近目标点或从地图弹窗发起。');
      return;
    }
    const dataUrl = captureFrameFromVideo();
    await completeCheckin(building, dataUrl, 'camera');
  });

  SELECTORS.fileInput().addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const building = inferCurrentTargetBuilding();
    if (!building) {
      alert('未找到附近可打卡建筑，请先在地图页靠近目标点或从地图弹窗发起。');
      return;
    }
    await completeCheckin(building, dataUrl, 'upload');
    e.target.value = '';
  });
}

function captureFrameFromVideo() {
  const video = SELECTORS.video();
  const canvas = SELECTORS.canvas();
  const width = video.videoWidth || 720;
  const height = video.videoHeight || 1280;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function startCheckinFlow(building) {
  // Switch to camera tab for user to take/upload a photo
  switchTab('#camera-section');
  SELECTORS.cameraHint().textContent = `目标：${building.name}（${building.city}）· 请拍摄或上传建筑照片进行打卡`;
  // Attach building target to state
  AppState.currentTargetBuildingId = building.id;
}

function inferCurrentTargetBuilding() {
  // Priority: explicit target set by popup, otherwise nearest within radius
  const explicitId = AppState.currentTargetBuildingId;
  if (explicitId) {
    return AppState.buildings.find((b) => b.id === explicitId) || null;
  }
  if (AppState.userPosition) {
    const nearest = findNearestBuilding(AppState.userPosition);
    if (nearest && nearest.distance <= nearest.building.radius_m) return nearest.building;
  }
  return null;
}

function simulateRecognition(imageDataUrl, building) {
  // Demo only: randomly succeed with higher chance if within radius
  const within = AppState.userPosition
    ? computeDistanceMeters(AppState.userPosition, { lat: building.lat, lng: building.lng }) <= building.radius_m
    : false;
  const baseProb = within ? 0.9 : 0.4;
  return Math.random() < baseProb;
}

async function completeCheckin(building, imageDataUrl, source) {
  // Geofence check
  if (!AppState.userPosition) {
    alert('需要当前位置以验证打卡范围，请先授权定位。');
    return;
  }
  const distance = computeDistanceMeters(AppState.userPosition, { lat: building.lat, lng: building.lng });
  if (distance > building.radius_m) {
    alert(`距离「${building.name}」约 ${distance.toFixed(0)} 米（需进入 ${building.radius_m} 米范围）`);
    return;
  }
  // Simulated vision recognition
  const ok = simulateRecognition(imageDataUrl, building);
  if (!ok) {
    alert('图片识别未通过（Demo 模拟结果）。请调整角度或更清晰地拍摄建筑主体后重试。');
    return;
  }
  // Persist to localStorage
  const record = {
    id: `checkin_${Date.now()}`,
    buildingId: building.id,
    buildingName: building.name,
    city: building.city,
    country: building.country,
    lat: building.lat,
    lng: building.lng,
    capturedAt: new Date().toISOString(),
    imageDataUrl,
    source,
  };
  const all = getAllCheckins();
  const already = all.find((r) => r.buildingId === building.id);
  if (already) {
    if (!confirm('你已打卡过该建筑，是否覆盖上一张照片？')) {
      return;
    }
    const updated = all.map((r) => (r.buildingId === building.id ? record : r));
    saveAllCheckins(updated);
  } else {
    all.push(record);
    saveAllCheckins(all);
  }
  AppState.currentTargetBuildingId = null;
  alert(`打卡成功：${building.name}`);
  renderCollection();
  switchTab('#collection-section');
}

function getAllCheckins() {
  try {
    const raw = localStorage.getItem('archi_checkins');
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

function saveAllCheckins(list) {
  localStorage.setItem('archi_checkins', JSON.stringify(list));
}

function renderCollection() {
  const list = getAllCheckins();
  SELECTORS.totalCheckins().textContent = list.length.toString();
  const cities = new Set(list.map((r) => r.city));
  const countries = new Set(list.map((r) => r.country));
  SELECTORS.citiesCount().textContent = cities.size.toString();
  SELECTORS.countriesCount().textContent = countries.size.toString();

  const grid = SELECTORS.cardsGrid();
  grid.innerHTML = '';
  for (const r of list) {
    const item = document.createElement('div');
    item.className = 'card';
    item.innerHTML = `
      <img src="${r.imageDataUrl}" alt="${r.buildingName}"/>
      <div class="card-body">
        <div class="name">${r.buildingName}</div>
        <div class="meta">${r.city}, ${r.country}</div>
        <div class="meta">${new Date(r.capturedAt).toLocaleString()}</div>
        <button class="secondary" data-delete="${r.id}">删除</button>
      </div>
    `;
    grid.appendChild(item);
  }

  grid.querySelectorAll('button[data-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete');
      const list = getAllCheckins();
      const updated = list.filter((r) => r.id !== id);
      saveAllCheckins(updated);
      renderCollection();
    });
  });

  renderAchievements(list);
}

function renderAchievements(checkins) {
  const defs = [
    { id: 'first_blood', name: '初次打卡', desc: '完成第一次建筑打卡', unlocked: (l) => l.length >= 1 },
    { id: 'city_3', name: '城市探索家 I', desc: '在 3 个城市完成打卡', unlocked: (l) => new Set(l.map((r) => r.city)).size >= 3 },
    { id: 'country_3', name: '环球行者 I', desc: '在 3 个国家/地区完成打卡', unlocked: (l) => new Set(l.map((r) => r.country)).size >= 3 },
    { id: 'ten_cards', name: '收藏达人', desc: '收藏 10 张建筑卡片', unlocked: (l) => l.length >= 10 },
  ];

  const ul = SELECTORS.achievements();
  ul.innerHTML = '';
  defs.forEach((a) => {
    const li = document.createElement('li');
    const ok = a.unlocked(checkins);
    li.innerHTML = `
      <div>
        <div style="font-weight:700">${a.name}</div>
        <div style="font-size:12px;color:#627d98">${a.desc}</div>
      </div>
      <span class="badge ${ok ? 'unlocked' : 'locked'}">${ok ? '已解锁' : '未达成'}</span>
    `;
    ul.appendChild(li);
  });
}

function initEvents() {
  SELECTORS.locateMeBtn().addEventListener('click', locateMe);
}

window.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initMap();
  initEvents();
  initNearbyCheckin();
  initCamera();
  loadBuildings();
  renderCollection();
});