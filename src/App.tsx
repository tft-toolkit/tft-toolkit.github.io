import { useLayoutEffect, useRef } from 'react';
import { HashRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { chibiImg, useIonicChibis } from './components/Chibi';
import { ChibiDock } from './components/ChibiDock';
import { SetDataProvider, useGame } from './data/SetDataContext';
import { desktop, DOWNLOAD_URL, useOverlayState, useUpdateState } from './lib/desktop';
import { useFx } from './lib/fx';
import { usePageScroll } from './lib/scroll';
import { useFavorites, useMyComps } from './lib/storage';
import AssistPage from './pages/Assist';
import RanksPage from './pages/Ranks';
import BuilderPage from './pages/Builder';
import ChampionPage from './pages/Champion';
import CompsPage from './pages/Comps';
import DatabasePage from './pages/Database';
import ItemsPage from './pages/Items';
import LadderPage from './pages/Ladder';
import OddsPage from './pages/Odds';
import OverlayPage from './pages/Overlay';
import PracticePage from './pages/Practice';
import SmeechPage from './pages/Smeech';

const NAV = [
  { to: '/', label: '陣容排行', end: true },
  { to: '/ladder', label: '台服排行榜', hint: '台服頂尖玩家的分數、最近對局和常玩陣容，每天更新' },
  { to: '/assist', label: '對局助手' },
  { to: '/builder', label: '組隊模擬器' },
  { to: '/smeech', label: '斯米奇解鎖' },
  { to: '/augments', label: '海克斯/裝備', hint: '海克斯強化評級與裝備統計排行，可切換' },
  { to: '/db', label: '角色資訊' },
  { to: '/items', label: '裝備合成', hint: '散件交叉合成表、手上散件能合什麼' },
  { to: '/odds', label: '搜牌機率', hint: '算搜到幾張的機率與期望花費' },
  { to: '/practice', label: '搜牌練習', hint: '照真實機率模擬商店，練手速' },
];

function GameModeButton() {
  const st = useOverlayState();
  if (!desktop?.overlay || !st) return null;
  return (
    <button
      className={`game-btn ${st.visible ? 'on' : ''}`}
      onClick={() => desktop?.overlay?.show()}
      title={`遊戲內模式：浮在遊戲上面的小視窗（${st.keys.toggle} 叫出／隱藏、${st.keys.through} 滑鼠穿透）。遊戲要用「無邊框視窗」模式。`}
    >
      🎮 遊戲內{st.visible ? '：開' : ''}
    </button>
  );
}

function UpdateBadge() {
  const u = useUpdateState();
  if (!u) return null;
  if (u.status === 'ready') {
    return (
      <button className="upd-btn ready" onClick={() => desktop?.update?.install()} title={`新版 v${u.version} 已下載完成，按一下或按 F5 重新啟動並安裝（不按的話，下次關閉程式時也會自動安裝）`}>
        ⟳<span className="upd-label"> 更新到 v{u.version}</span>
      </button>
    );
  }
  if (u.status === 'downloading') {
    return (
      <span className="upd-btn" title={`正在背景下載新版 v${u.version}，下載完會出現「更新」按鈕`}>
        ⬇<span className="upd-label"> 下載新版 {u.percent}%</span>
      </span>
    );
  }
  if (u.status === 'checking') {
    return (
      <span className="upd-btn" title="正在檢查有沒有新版">
        ⟳<span className="upd-label"> 檢查中…</span>
      </span>
    );
  }
  return (
    <button
      className="upd-btn check"
      onClick={() => desktop?.update?.check()}
      title={`目前 v${u.current}${u.status === 'latest' ? '，已是最新版' : ''}${u.status === 'error' ? `，上次檢查失敗：${u.error}` : ''}。按一下（或按 F5）檢查更新`}
    >
      ⟳<span className="upd-label"> {u.status === 'latest' ? '已是最新' : '檢查更新'}</span>
    </button>
  );
}

function VersionLine() {
  const u = useUpdateState();
  if (!u) return null;
  const text: Record<typeof u.status, string> = {
    idle: '',
    checking: '檢查更新中…',
    latest: '已是最新版',
    downloading: `下載新版 v${u.version}：${u.percent}%`,
    ready: `新版 v${u.version} 已下載，按上方「更新」、按 F5 或關閉程式即可安裝`,
    error: '檢查更新失敗',
  };
  const canCheck = u.status === 'idle' || u.status === 'latest' || u.status === 'error';
  return (
    <p className="ver-line">
      桌面版 v{u.current}
      {text[u.status] && <span title={u.status === 'error' ? u.error : undefined}>・{text[u.status]}</span>}
      {canCheck && (
        <button className="link-btn" onClick={() => desktop?.update?.check()}>
          檢查更新
        </button>
      )}
      {u.status === 'error' && (
        <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
          手動下載最新版
        </a>
      )}
    </p>
  );
}

function useMineSource() {
  const loc = useLocation();
  if (loc.pathname !== '/') return null;
  const src = new URLSearchParams(loc.search).get('src');
  return src === 'fav' || src === 'custom' ? src : null;
}

function MineLinks() {
  const { favs } = useFavorites();
  const { comps } = useMyComps();
  const src = useMineSource();
  return (
    <div className="top-mine">
      <Link to="/?src=fav" className={`mine-btn ${src === 'fav' ? 'on' : ''}`} title="按陣容右側的 ☆ 收藏的陣容">
        ★<span className="mine-label"> 我的最愛</span>
        <b>{favs.length}</b>
      </Link>
      <Link to="/?src=custom" className={`mine-btn ${src === 'custom' ? 'on' : ''}`} title="在組隊模擬器存下的陣容，可匯出／匯入">
        ✎<span className="mine-label"> 我的陣容</span>
        <b>{comps.length}</b>
      </Link>
    </div>
  );
}

function DownloadButton() {
  if (desktop) return null;
  return (
    <a className="dl-btn" href={DOWNLOAD_URL} target="_blank" rel="noreferrer" title="下載 Windows 桌面版（含遊戲內模式）">
      ⬇<span className="dl-label"> 桌面版</span>
    </a>
  );
}

function Shell() {
  usePageScroll();
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);
  const data = useGame();
  const [fx, setFx] = useFx();
  const chibis = useIonicChibis();
  const mineSrc = useMineSource();
  useLayoutEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector('a.active');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const bounds = nav.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    nav.scrollLeft += tab.left + tab.width / 2 - bounds.left - bounds.width / 2;
  }, [pathname, mineSrc]);
  return (
    <>
      <div className="fx-bg" aria-hidden />
      <header className="topbar">
        <NavLink to="/" className="brand">
          <span className="logo-chibi">
            <img src={chibiImg(chibis.version, chibis.list[0].id)} alt={chibis.list[0].name} />
          </span>
          <span className="brand-text">聯盟戰棋小工具</span>
          <span className="set-tag">第 {data.setNumber} 季</span>
        </NavLink>
        <nav ref={navRef}>
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              title={n.hint}
              className={({ isActive }) => {
                if (n.to === '/db' && pathname.startsWith('/champion/')) return 'active';
                return isActive && !(n.to === '/' && mineSrc) ? 'active' : '';
              }}
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <MineLinks />
        <GameModeButton />
        <UpdateBadge />
        <DownloadButton />
        <button className={`fx-toggle ${fx ? 'on' : ''}`} onClick={() => setFx(!fx)} title="背景光暈、動畫與應援小人">
          ✦<span className="fx-label"> 特效{fx ? '開' : '關'}</span>
        </button>
      </header>
      <Routes>
        <Route path="/" element={<CompsPage />} />
        <Route path="/builder" element={<BuilderPage />} />
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/odds" element={<OddsPage />} />
        <Route path="/db" element={<DatabasePage />} />
        <Route path="/smeech" element={<SmeechPage />} />
        <Route path="/ionic" element={<Navigate to="/" replace />} />
        <Route path="/champion/:id" element={<ChampionPage />} />
        <Route path="/assist" element={<AssistPage />} />
        <Route path="/augments" element={<RanksPage />} />
        <Route path="/compare" element={<Navigate to="/" replace />} />
        <Route path="/me" element={<Navigate to="/" replace />} />
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/ladder" element={<LadderPage />} />
        <Route path="/settings" element={<Navigate to="/" replace />} />
      </Routes>
      <footer className="footer muted small">
        遊戲資料來自 {data.source === 'ddragon' ? 'Riot Data Dragon ＋ 社群整理的羈絆資料' : 'CommunityDragon'}（
        {new Date(data.fetchedAt).toLocaleDateString('zh-TW')} 更新）。
        社群陣容、出裝、站位與強化評級整理自{' '}
        <a href="https://www.metatft.com/" target="_blank" rel="noreferrer">
          MetaTFT
        </a>
        ，強化評級由原作者編寫；本工具與 MetaTFT 無關，數據的著作權屬於原作者。
        <VersionLine />
        <p className="legal">
          聯盟戰棋小工具並未獲得 Riot Games 認可，亦不代表 Riot Games 或任何官方參與製作、管理 Riot Games 遊戲之人員的觀點或意見。Riot Games
          及所有相關財產均為 Riot Games, Inc. 的商標或註冊商標。
          <br />
          TFT Toolkit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in
          producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of
          Riot Games, Inc.
        </p>
      </footer>
      {fx && <ChibiDock />}
    </>
  );
}

function Root() {
  const loc = useLocation();
  return loc.pathname === '/overlay' ? <OverlayPage /> : <Shell />;
}

export default function App() {
  return (
    <HashRouter>
      <SetDataProvider>
        <Root />
      </SetDataProvider>
    </HashRouter>
  );
}
