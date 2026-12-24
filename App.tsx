import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import { useGallery } from './hooks/useGallery';
import { Photo, ViewMode } from './types';
import ProtectedImage from './components/ProtectedImage';
import Lightbox from './components/Lightbox';
import VirtualPhotoGrid from './components/VirtualPhotoGrid';
import GalleryLoadMore from './components/GalleryLoadMore';
import type { SavedMapView } from './components/PhotoMapView';
import AdminPanel from './components/AdminPanel';
import AIAnalysisPanel from './components/AIAnalysisPanel';
import CreativePanel from './components/CreativePanel';
import ExifFramePanel from './components/ExifFramePanel';
import PixelStretchPanel from './components/PixelStretchPanel';
import Slideshow from './components/Slideshow';
import { adminFetch } from './services/adminAuth';
import { Grid, Images, Search, ChevronDown, Camera, Instagram, Mail, Clock, Settings, RefreshCw, Wifi, WifiOff, Loader2, Play, Check, Square, Trash2, X, Brain, Sparkles, ListChecks, SquareCheckBig, LogIn, LogOut, ShieldCheck, Menu, MapPin } from 'lucide-react';

const PhotoMapView = lazy(() => import('./components/PhotoMapView'));

// 妫€娴嬫槸鍚︿负鏈湴璁块棶锛堝彧鏈夋湰鍦版墠鑳界湅鍒扮鐞嗗叆鍙ｏ級

const toolbarActionClass = 'touch-manipulation inline-flex h-10 w-10 items-center justify-center rounded-md text-gray-400 transition-all hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 disabled:cursor-not-allowed disabled:opacity-50';
const toolbarActionActiveClass = 'touch-manipulation inline-flex h-10 w-10 items-center justify-center rounded-md bg-gold text-obsidian shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70';
const toolbarGroupLabelClass = 'inline-flex h-10 items-center px-2 text-xs font-medium tracking-wider text-gray-500 whitespace-nowrap';
const footerIconButtonClass = 'touch-manipulation inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-gray-400 transition-colors hover:bg-gold hover:text-obsidian focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70';

interface ResetJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  step?: string;
  error?: string;
  result?: {
    totalPhotos?: number;
    cacheCleared?: number;
    cacheSizeBefore?: string;
  };
}

const App: React.FC = () => {
  // 鍏ㄥ眬鍥剧墖淇濇姢锛氱鐢ㄥ彸閿€佹嫋鎷姐€侀€夋嫨
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      // 鍙繚鎶ゅ浘鐗囧尯鍩燂紝鍏朵粬鍖哄煙锛堝鎸夐挳锛夊厑璁稿彸閿?
      const target = e.target as HTMLElement;
      if (target.tagName === 'IMG' || target.closest('.protected-image')) {
        e.preventDefault();
      }
    };
    
    const handleDragStart = (e: DragEvent) => {
      e.preventDefault();
    };
    
    const handleSelectStart = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'IMG') {
        e.preventDefault();
      }
    };
    
    // 绂佺敤淇濆瓨蹇嵎閿?
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+S / Cmd+S
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('selectstart', handleSelectStart);
    document.addEventListener('keydown', handleKeyDown);
    
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('selectstart', handleSelectStart);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Use the gallery hook for API integration
  const {
    photos,
    categories,
    sources,
    stats,
    config,
    isLoading,
    isRefreshing,
    error,
    isApiAvailable,
    isConnected,
    refresh,
    reload,
    filterByCategory,
    currentCategory,
    filteredPhotos,
    addSource,
    removeSource,
    scanSource,
    searchQuery,
    searchMode,
    isSearching,
    searchResults,
    setSearchQuery,
    setSearchMode,
    performSearch,
    clearSearch,
    totalPhotos, hasMore, isLoadingMore, loadMore, getAllPhotos, getAllPhotoIds, query, revision,
  } = useGallery({
    enableRealtime: true,
    autoRefresh: false,
  });

  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.MASONRY);
  const [showAdmin, setShowAdmin] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  
  // Multi-select state
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState<Set<string>>(new Set());
  
  // Slideshow state
  const [showSlideshow, setShowSlideshow] = useState(false);
  const [slideshowIndex, setSlideshowIndex] = useState(0);
  const [slideshowPhotos, setSlideshowPhotos] = useState<Photo[]>([]);
  const [isPreparingSlideshow, setIsPreparingSlideshow] = useState(false);
  const slideshowRequest = useRef(0);
  const [mapPhoto, setMapPhoto] = useState<Photo | null>(null);
  const savedMapView = useRef<SavedMapView | null>(null);
  const latestQuery = useRef(query);
  latestQuery.current = query;
  const startSlideshow = useRef<(index: number) => Promise<void>>(async () => {});
  const slideshowBusy = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  
  // AI Analysis state
  const [showAIAnalysis, setShowAIAnalysis] = useState(false);
  const [aiAnalysisPhoto, setAiAnalysisPhoto] = useState<Photo | undefined>(undefined);
  const [showCreativePanel, setShowCreativePanel] = useState(false);
  // The gallery clears and repaginates its results on every realtime refresh.
  // Keep the editor's photo choices stable until the user closes the panel.
  const [stretchSession, setStretchSession] = useState<{ photos: Photo[]; initialPhotoId: string } | null>(null);
  const openPixelStretch = (photo: Photo) => setStretchSession({
    photos: photos.some(item => item.id === photo.id) ? photos : [photo, ...photos],
    initialPhotoId: photo.id,
  });
  const [exifFramePhoto, setExifFramePhoto] = useState<Photo | undefined>(undefined);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  
  // Mobile overlay state - for touch devices
  const [mobileOverlayPhotoId, setMobileOverlayPhotoId] = useState<string | null>(null);
  
  // Hero section state
  const [heroIndex, setHeroIndex] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [isAtPageTop, setIsAtPageTop] = useState(true);
  const [isGalleryBrowsing, setIsGalleryBrowsing] = useState(false);
  const [isToolbarVisible, setIsToolbarVisible] = useState(true);
  const [usesTouchToolbar, setUsesTouchToolbar] = useState(false);
  const galleryRef = useRef<HTMLElement | null>(null);
  const toolbarRef = useRef<HTMLElement | null>(null);
  const toolbarLauncherRef = useRef<HTMLButtonElement | null>(null);
  const toolbarHideTimer = useRef<number | null>(null);
  const [heroPhotos, setHeroPhotos] = useState<Photo[]>([]);
  
  // 棣栭〉绌洪棽妫€娴?- 10绉掓棤鎿嶄綔鑷姩杩涘叆骞荤伅鐗?
  const [homeIdleSeconds, setHomeIdleSeconds] = useState(0);
  const [idlePaused, setIdlePaused] = useState(false);

  // 鏄惁鏄剧ず绠＄悊鍔熻兘锛堝彧鏈夋湰鍦拌闂墠鏄剧ず锛?
  const showRemoteTools = isApiAvailable;
  const showAdminFeatures = isAdmin && isApiAvailable;

  useEffect(() => {
    let cancelled = false;
    fetch('/photowall/api/auth/session')
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!cancelled) setIsAdmin(data?.data?.role === 'admin'); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });
    return () => { cancelled = true; };
  }, []);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsLoggingIn(true);
    setLoginError('');
    try {
      const response = await fetch('/photowall/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword, code: loginCode })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || '登录失败。');
      setIsAdmin(true);
      setShowLogin(false);
      setLoginPassword('');
      setLoginCode('');
    } catch (error) {
      setLoginError((error as Error).message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const logout = async () => {
    await fetch('/photowall/api/auth/logout', { method: 'POST' });
    setIsAdmin(false);
    setShowAdmin(false);
    setIsMultiSelectMode(false);
    setShowCreativePanel(false);
  };

  // Get app name and photographer name from config or fallback
  const appName = config?.appName || 'SPRINKLER';
  const photographerName = config?.photographerName || 'Sprinkler';

  // 鑾峰彇妯浘鐢ㄤ簬棣栭〉 Hero 灞曠ず
  useEffect(() => {
    if (heroPhotos.length || !photos.length) return;
    const landscape = photos.filter(photo => !photo.dimensions || photo.dimensions.width >= photo.dimensions.height);
    setHeroPhotos((landscape.length ? landscape : photos).slice(0, 5));
  }, [photos, heroPhotos.length]);

  useEffect(() => {
    setSelectedPhotoIndex(null); setMapPhoto(null); setSelectedPhotos(new Set());
    slideshowRequest.current++; slideshowBusy.current = false; setIsPreparingSlideshow(false);
  }, [query, revision]);

  // Hero Image Auto-Rotation - 12绉掑垏鎹竴娆?
  useEffect(() => {
    if (heroPhotos.length === 0) return;
    const interval = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroPhotos.length);
    }, 12000);
    return () => clearInterval(interval);
  }, [heroPhotos.length]);

  // Touch devices have no reliable edge-hover state.  In gallery browsing
  // mode they use a compact launcher instead of keeping the whole toolbar on
  // screen.
  useEffect(() => {
    const mediaQuery = window.matchMedia('(hover: none), (pointer: coarse)');
    const updatePointerMode = () => setUsesTouchToolbar(mediaQuery.matches);
    updatePointerMode();
    mediaQuery.addEventListener('change', updatePointerMode);
    return () => mediaQuery.removeEventListener('change', updatePointerMode);
  }, []);

  // Scroll detection
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
      setIsAtPageTop(window.scrollY <= 4);
      // The header becomes a floating toolbar only once the visitor reaches
      // the gallery. Desktop uses the top-edge reveal; touch uses a launcher.
      // The header's sticky behaviour is affected by the page's flex layout.
      // Use the gallery anchor instead, so the floating toolbar has a stable
      // trigger regardless of viewport size or the header's computed position.
      const galleryTop = galleryRef.current?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
      const browsingGallery = window.scrollY > 260 && galleryTop < 120;
      setIsGalleryBrowsing(browsingGallery);
      if (!browsingGallery) {
        setIsToolbarVisible(true);
      } else {
        setIsToolbarVisible(false);
      }
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [usesTouchToolbar]);

  useEffect(() => () => {
    if (toolbarHideTimer.current !== null) window.clearTimeout(toolbarHideTimer.current);
  }, []);

  // Some browsers do not dispatch a reliable enter event to a transparent
  // fixed element after a transformed toolbar is hidden. Listen at window
  // level as well, so the full top-edge zone always wakes the toolbar.
  useEffect(() => {
    if (usesTouchToolbar || !isGalleryBrowsing || isToolbarVisible || !window.matchMedia('(hover: hover)').matches) return;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.clientY > 96) return;
      if (toolbarHideTimer.current !== null) window.clearTimeout(toolbarHideTimer.current);
      toolbarHideTimer.current = null;
      setIsToolbarVisible(true);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [isGalleryBrowsing, isToolbarVisible, usesTouchToolbar]);

  const revealToolbar = () => {
    if (toolbarHideTimer.current !== null) window.clearTimeout(toolbarHideTimer.current);
    toolbarHideTimer.current = null;
    setIsToolbarVisible(true);
  };
  const hideToolbar = () => {
    if (isGalleryBrowsing && !usesTouchToolbar && window.matchMedia('(hover: hover)').matches) {
      if (toolbarHideTimer.current !== null) window.clearTimeout(toolbarHideTimer.current);
      toolbarHideTimer.current = window.setTimeout(() => {
        setIsToolbarVisible(false);
        toolbarHideTimer.current = null;
      }, 420);
    }
  };

  // When a touch user has opened the toolbar, a tap outside it returns to the
  // compact launcher. Touches inside the toolbar must remain interactive.
  useEffect(() => {
    if (!usesTouchToolbar || !isGalleryBrowsing || !isToolbarVisible) return;

    const closeOnOutsideTap = (event: PointerEvent) => {
      const target = event.target as Node;
      if (toolbarRef.current?.contains(target) || toolbarLauncherRef.current?.contains(target)) return;
      setIsToolbarVisible(false);
    };

    document.addEventListener('pointerdown', closeOnOutsideTap, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsideTap, true);
  }, [isGalleryBrowsing, isToolbarVisible, usesTouchToolbar]);
  
  // ================================================================
  // 棣栭〉绌洪棽妫€娴?- 10绉掓棤鎿嶄綔鑷姩杩涘叆骞荤伅鐗?
  // 娉ㄦ剰锛氬ぇ鍥鹃瑙?Lightbox)鎵撳紑鏃朵笉瑙﹀彂鑷姩骞荤伅鐗?
  // ================================================================
  useEffect(() => {
    // 濡傛灉宸茬粡鍦ㄥ够鐏墖妯″紡锛屾垨鎵撳紑浜?Lightbox锛屼笉鎵ц绌洪棽妫€娴?
    if (showSlideshow || stretchSession || selectedPhotoIndex !== null || !isAtPageTop) {
      setHomeIdleSeconds(0);
      return;
    }
    
    const IDLE_THRESHOLD = 10; // 10绉?
    
    const interval = setInterval(() => {
      if (idlePaused || photos.length === 0) return;
      
      setHomeIdleSeconds((prev) => {
        const next = prev + 1;
        if (next >= IDLE_THRESHOLD) {
          // 杈惧埌闃堝€硷紝鑷姩杩涘叆骞荤伅鐗?
          void startSlideshow.current(0);
          return 0;
        }
        return next;
      });
    }, 1000);
    
    return () => clearInterval(interval);
  }, [showSlideshow, stretchSession, idlePaused, photos.length, selectedPhotoIndex, isAtPageTop]);
  
  // 鐢ㄦ埛鎿嶄綔鏃堕噸缃椤电┖闂茶鏃?
  useEffect(() => {
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    const handler = () => setHomeIdleSeconds(0);
    
    events.forEach((e) => window.addEventListener(e, handler));
    return () => events.forEach((e) => window.removeEventListener(e, handler));
  }, []);

  const handleNext = async () => {
    if (selectedPhotoIndex === null) return;
    const snapshot = query;
    if (selectedPhotoIndex === filteredPhotos.length - 1 && hasMore && !await loadMore()) return;
    if (snapshot !== latestQuery.current) return;
    if (selectedPhotoIndex < totalPhotos - 1) setSelectedPhotoIndex(selectedPhotoIndex + 1);
  };

  const handlePrev = () => {
    if (selectedPhotoIndex === null) return;
    if (selectedPhotoIndex > 0) {
      setSelectedPhotoIndex(selectedPhotoIndex - 1);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    try {
      const response = await adminFetch(`/photowall/api/photo/${photoId}`, {
        method: 'DELETE',
      });
      
      const result = await response.json();
      
      if (result.success) {
        await refresh();
        console.log('鉁?Photo deleted successfully');
      } else {
        console.error('Failed to delete photo:', result.error);
        alert('Failed to delete photo: ' + result.error);
      }
    } catch (error) {
      console.error('Error deleting photo:', error);
      alert('Error deleting photo: ' + (error as Error).message);
    }
  };

  const handleReset = async () => {
    if (isResetting) return;

    if (!confirm('鈿狅笍 Reset Gallery?\n\nThis will:\n1. Delete ALL cached thumbnails\n2. Rebuild thumbnails in the background\n\nYou can keep using the app while the reset job runs.\n\nContinue?')) {
      return;
    }

    setIsResetting(true);

    try {
      const response = await adminFetch('/photowall/api/reset', {
        method: 'POST',
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Failed to start reset job');
      }

      let job = result.data as ResetJob;
      while (job.status === 'queued' || job.status === 'running') {
        await new Promise(resolve => setTimeout(resolve, 1000));

        const jobResponse = await fetch(`/photowall/api/reset/jobs/${job.id}`);
        const jobResult = await jobResponse.json();
        if (!jobResponse.ok || !jobResult.success) {
          throw new Error(jobResult.error || 'Failed to load reset job');
        }
        job = jobResult.data as ResetJob;
      }

      if (job.status !== 'completed') {
        throw new Error(job.error || 'Reset job failed');
      }

      await reload();

      const resetResult = job.result || {};
      alert(`鉁?Reset Completed!\n\nCleared ${resetResult.cacheCleared || 0} cached thumbnails\nRebuilt ${resetResult.totalPhotos || 0} photos\n\nCache size before reset: ${resetResult.cacheSizeBefore || '0.00'}MB`);
    } catch (error) {
      console.error('Error resetting gallery:', error);
      alert('Error resetting gallery: ' + (error as Error).message);
    } finally {
      setIsResetting(false);
    }
  };

  // Multi-select handlers
  const toggleMultiSelectMode = () => {
    setIsMultiSelectMode(!isMultiSelectMode);
    if (!isMultiSelectMode) {
      setSelectedPhotos(new Set());
    }
  };

  const togglePhotoSelection = (photoId: string) => {
    setSelectedPhotos((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(photoId)) {
        newSet.delete(photoId);
      } else {
        newSet.add(photoId);
      }
      return newSet;
    });
  };

  const selectAll = async () => {
    const snapshot = query;
    try {
      const ids = await getAllPhotoIds();
      if (snapshot === latestQuery.current) setSelectedPhotos(new Set(ids));
    }
    catch (error) { setActionError((error as Error).message); }
  };

  const deselectAll = () => {
    setSelectedPhotos(new Set());
  };

  const handleMultiDelete = async () => {
    if (selectedPhotos.size === 0) return;
    
    const confirmed = confirm(
      `鈿狅笍 Delete ${selectedPhotos.size} photos?\n\nThis will permanently delete these photos and their thumbnails. This action cannot be undone.`
    );
    
    if (!confirmed) return;

    const idsToDelete = Array.from(selectedPhotos);
    let successCount = 0;
    let failCount = 0;

    for (const photoId of idsToDelete) {
      try {
        const response = await adminFetch(`/photowall/api/photo/${photoId}`, {
          method: 'DELETE',
        });
        const result = await response.json();
        if (result.success) {
          successCount++;
        } else {
          failCount++;
        }
      } catch (error) {
        console.error('Error deleting photo:', photoId, error);
        failCount++;
      }
    }

    await refresh();
    setSelectedPhotos(new Set());
    setIsMultiSelectMode(false);
    
    if (failCount > 0) {
      alert(`鉁?Deleted ${successCount} photos\n鉂?Failed to delete ${failCount} photos`);
    } else {
      alert(`鉁?Successfully deleted ${successCount} photos`);
    }
  };

  const openSlideshow = async (startIndex: number = 0) => {
    if (slideshowBusy.current || showSlideshow) return;
    slideshowBusy.current = true;
    const request = ++slideshowRequest.current;
    setIsPreparingSlideshow(true); setActionError(null);
    try {
      const allPhotos = await getAllPhotos();
      if (request !== slideshowRequest.current) return;
      setSlideshowPhotos(allPhotos); setSlideshowIndex(startIndex); setShowSlideshow(true);
    } catch (error) { if (request === slideshowRequest.current) setActionError((error as Error).message); }
    finally { if (request === slideshowRequest.current) { slideshowBusy.current = false; setIsPreparingSlideshow(false); } }
  };

  startSlideshow.current = openSlideshow;

  const scrollToGallery = () => {
    document.getElementById('gallery')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCategoryClick = (cat: string) => {
    filterByCategory(cat);
    scrollToGallery();
  };

  const currentHeroPhoto = heroPhotos[heroIndex];

  // Loading state
  if (isLoading) {
    return (
      <div className="min-h-screen bg-obsidian text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 size={48} className="animate-spin text-gold" />
          <p className="text-gray-400">Loading gallery...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-obsidian text-white flex flex-col font-sans overflow-x-hidden">
      
      {/* Connection Status Indicator - 鍙湪鏈湴鏄剧ず */}
      {showAdminFeatures && (
        <div className={`fixed top-4 right-4 z-50 flex items-center gap-2 px-3 py-1.5 rounded-full text-xs transition-all ${
          isConnected 
            ? 'bg-green-500/20 text-green-400' 
            : 'bg-yellow-500/20 text-yellow-400'
        }`}>
          {isConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
          <span className="hidden sm:inline">
            {isConnected ? 'Live' : 'API Only'}
          </span>
        </div>
      )}

      {/* 1. Full Screen Hero Section */}
      <section className="relative h-[100svh] min-h-[600px] md:h-screen w-full overflow-hidden flex items-center justify-center">
        
        {/* Dynamic Frosted Background */}
        <div className="absolute inset-0 z-0">
          {heroPhotos.map((photo, index) => (
            <div 
              key={photo.id}
              className={`absolute inset-0 bg-cover bg-center transition-opacity duration-[2000ms] ease-in-out blur-3xl scale-110 opacity-60 ${
                index === heroIndex ? 'opacity-100' : 'opacity-0'
              }`}
              style={{ backgroundImage: `url(${photo.thumbnail || photo.url})` }}
            />
          ))}
          <div className="absolute inset-0 bg-black/45" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,rgba(15,15,17,0.35)_48%,rgba(15,15,17,0.9)_100%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-obsidian/20 via-transparent to-obsidian" />
        </div>

        {/* Hero Content */}
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-4 py-16 text-center sm:px-6 sm:py-20">
           
           {/* Main cover image */}
           <div className="animate-fade-in mb-5 w-full max-w-6xl sm:mb-7">
              <div className="relative h-[46svh] min-h-[280px] max-h-[620px] w-full overflow-hidden rounded-lg border border-white/10 bg-black/45 shadow-2xl sm:h-[52svh]">
                 {heroPhotos.map((photo, index) => (
                   <div
                     key={`${photo.id}-fill`}
                     className={`absolute inset-0 bg-cover bg-center blur-2xl scale-110 transition-opacity duration-[1500ms] ${
                       index === heroIndex ? 'opacity-45' : 'opacity-0'
                     }`}
                     style={{ backgroundImage: `url(${photo.thumbnail || photo.url})` }}
                   />
                 ))}
                 <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-black/20" />
                 {/* Carousel Images - 浣跨敤鍘熷浘 */}
                 {heroPhotos.map((photo, index) => (
                    <img 
                      key={photo.id}
                      src={photo.url}
                      alt={photo.title}
                      className={`absolute inset-0 w-full h-full object-contain p-2 transition-opacity duration-[1500ms] sm:p-4 ${
                        index === heroIndex ? 'opacity-100' : 'opacity-0'
                      }`}
                      draggable={false}
                    />
                 ))}
                 
                 {/* Overlay Text inside image - 鍙樉绀哄垎绫?*/}
                 <div className="absolute bottom-0 left-0 right-0 p-4 text-left sm:p-6">
                    {currentHeroPhoto && (
                      <p className="inline-flex rounded-full bg-black/45 px-3 py-1.5 text-xs uppercase tracking-widest text-gold backdrop-blur-sm sm:text-sm">
                        {currentHeroPhoto.category}
                      </p>
                    )}
                 </div>
              </div>
           </div>

           {/* Branding */}
           <div className="animate-slide-up mb-8 max-w-full">
             <h1 className="text-4xl sm:text-5xl md:text-7xl font-serif text-white tracking-tight md:tracking-tighter mb-2 break-words">
               {appName}
             </h1>
             <p className="text-xs sm:text-sm md:text-base text-gray-300 tracking-[0.18em] sm:tracking-[0.3em] font-light uppercase leading-relaxed max-w-full">
               Photography by {photographerName}
             </p>
           </div>

           {/* Scroll Down Indicator - 鍥哄畾鍦ㄥ簳閮?*/}
           <button 
             onClick={scrollToGallery}
             className="absolute bottom-6 left-1/2 z-20 -translate-x-1/2 touch-manipulation animate-pulse-slow rounded-full px-4 py-2 text-white/55 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
             aria-label="Explore gallery"
           >
             <div className="flex flex-col items-center gap-2">
               <span className="text-[10px] uppercase tracking-widest">Explore Gallery</span>
               <ChevronDown size={24} />
             </div>
           </button>
           
           {/* 绌洪棽鍊掕鏃舵彁绀?- 鑷姩鎾斁骞荤伅鐗?*/}
           {homeIdleSeconds > 0 && !showSlideshow && (
             <div className="absolute bottom-24 left-1/2 transform -translate-x-1/2 z-20 w-[calc(100%-2rem)] max-w-sm">
               <div className="bg-black/60 backdrop-blur-sm px-4 py-2 rounded-full text-white/70 text-xs sm:text-sm flex items-center justify-center gap-2 animate-fade-in">
                 <Play size={14} className="text-yellow-400" />
                 <span>
                    {homeIdleSeconds < 10
                      ? `${10 - homeIdleSeconds}s until slideshow`
                      : 'Starting...'}
                 </span>
               </div>
             </div>
           )}
        </div>
      </section>

      {/* 桌面端：鼠标贴近上边缘时呼出悬浮工具栏。 */}
      {isGalleryBrowsing && !isToolbarVisible && !usesTouchToolbar && (
        <div
          className="fixed inset-x-0 top-0 z-50 h-24 cursor-n-resize"
          onMouseEnter={revealToolbar}
          aria-hidden="true"
        />
      )}

      {/* 移动端：下滑至图库后收成单一悬浮入口，避免工具栏遮挡图片。 */}
      {isGalleryBrowsing && !isToolbarVisible && usesTouchToolbar && (
        <button
          ref={toolbarLauncherRef}
          type="button"
          onClick={revealToolbar}
          className="fixed right-3 top-3 z-50 inline-flex h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-obsidian/95 px-3 text-gray-100 shadow-xl shadow-black/50 backdrop-blur-md transition-transform duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
          aria-label="打开工具栏"
          title="打开工具栏"
        >
          <Menu size={20} />
          <span className="text-xs font-medium">工具</span>
        </button>
      )}

      {/* 2. Navigation / Floating Toolbar */}
      <header
        ref={toolbarRef}
        onMouseEnter={revealToolbar}
        onMouseLeave={hideToolbar}
        className={`${isGalleryBrowsing
          ? 'fixed inset-x-2 top-2 z-40 rounded-2xl border border-white/10 shadow-2xl shadow-black/40'
          : 'sticky top-0 z-40 border-b border-white/5'} transition-[transform,opacity,margin,border-radius,box-shadow,background-color] duration-500 ease-out ${
          isGalleryBrowsing && !isToolbarVisible ? '-translate-y-[calc(100%+1rem)] opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
        } ${scrolled ? 'bg-obsidian/95 backdrop-blur-md py-2' : 'bg-obsidian py-4'}`}
      >
        <div className="max-w-7xl mx-auto px-3 md:px-6 flex items-center justify-between gap-3">
          <div className={`hidden sm:flex flex-col min-w-0 transition-all duration-300 ${scrolled ? 'opacity-100' : 'opacity-0 lg:opacity-100'}`}>
             {scrolled && <span className="font-serif text-lg tracking-tight">{appName}</span>}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2 md:flex-nowrap md:gap-3 min-w-0">
            {/* Search Box - 绉诲姩绔畝鍖?*/}
            <div className="flex basis-full md:basis-auto flex-1 items-center gap-1.5 rounded-xl border border-white/10 bg-black/20 px-2.5 py-2 shadow-inner shadow-black/20 md:max-w-md md:px-3 md:py-1.5">
              <Search size={16} className="text-gray-500 flex-shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && performSearch()}
                placeholder="搜索..."
                className="min-w-0 flex-1 bg-transparent border-none outline-none text-[16px] sm:text-sm text-white placeholder-gray-500"
              />
              {searchQuery && (
                <button
                  onClick={clearSearch}
                  className="touch-manipulation inline-flex h-8 w-8 items-center justify-center rounded text-gray-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X size={14} />
                </button>
              )}
              {/* Search Mode Toggle - 妗岄潰绔樉绀?*/}
              <button
                onClick={() => setSearchMode(searchMode === 'fuzzy' ? 'semantic' : 'fuzzy')}
                className={`hidden md:inline-block text-xs px-2 py-0.5 rounded border transition-colors ${
                  searchMode === 'semantic'
                    ? 'border-gold text-gold'
                    : 'border-gray-600 text-gray-500 hover:border-gray-400'
                }`}
                title={searchMode === 'fuzzy' ? '模糊搜索 - 点击切换语义搜索' : '语义搜索 - 点击切换模糊搜索'}
              >
                {searchMode === 'fuzzy' ? '模糊' : '语义'}
              </button>
              <button
                onClick={performSearch}
                disabled={isSearching || !searchQuery.trim()}
                className="touch-manipulation inline-flex h-9 w-9 items-center justify-center rounded bg-gold/20 text-gold transition-colors hover:bg-gold/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:w-8"
                aria-label="Search"
                title="Search"
              >
                {isSearching ? <Loader2 size={16} className="animate-spin sm:w-3.5 sm:h-3.5" /> : <Search size={16} className="sm:w-3.5 sm:h-3.5" />}
              </button>
            </div>

            {/* 浏览：视图切换与放映 */}
            <div className="flex flex-shrink-0 gap-1 rounded-xl border border-white/10 bg-white/5 p-1 shadow-sm shadow-black/20">
              <span className={toolbarGroupLabelClass}>布局</span>
              <button 
                onClick={() => setViewMode(ViewMode.GRID)}
                className={viewMode === ViewMode.GRID ? toolbarActionActiveClass : toolbarActionClass}
                title="浏览：方形网格（1:1）"
                aria-label="1:1 方形网格"
              >
                <Grid size={18} />
              </button>
              <button 
                onClick={() => setViewMode(ViewMode.MASONRY)}
                className={viewMode === ViewMode.MASONRY ? toolbarActionActiveClass : toolbarActionClass}
                title="浏览：瀑布流视图"
                aria-label="瀑布流视图"
              >
                <Images size={18} />
              </button>
              <button 
                onClick={() => setViewMode(ViewMode.TIMELINE)}
                className={viewMode === ViewMode.TIMELINE ? toolbarActionActiveClass : toolbarActionClass}
                title="浏览：时间线视图"
                aria-label="时间线视图"
              >
                <Clock size={18} />
              </button>
              {isApiAvailable && <button onClick={() => setViewMode(ViewMode.MAP)}
                className={viewMode === ViewMode.MAP ? toolbarActionActiveClass : toolbarActionClass}
                title="浏览：地图相册" aria-label="地图相册" aria-pressed={viewMode === ViewMode.MAP}>
                <MapPin size={18} />
              </button>}
              {/* Slideshow Button */}
              <button
                onClick={() => void openSlideshow(0)}
                disabled={isPreparingSlideshow}
                className={`${toolbarActionClass} ml-1 border-l border-white/10 hover:text-gold`}
                title="浏览：开始放映"
                aria-label="开始放映"
              >
                {isPreparingSlideshow ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} />}
              </button>
            </div>

            {/* 智能：可供远程访问的分析功能 */}
            {showRemoteTools && (
              <div className="hidden md:flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1 shadow-sm shadow-black/20">
                <span className={toolbarGroupLabelClass}>智能</span>
                <button
                  onClick={() => {
                    setAiAnalysisPhoto(undefined);
                    setShowAIAnalysis(true);
                  }}
                  className={`${toolbarActionClass} bg-white/5 hover:text-gold`}
                  title="智能：AI 分析与批量任务"
                  aria-label="AI 分析与批量任务"
                >
                  <Brain size={18} />
                </button>
              </div>
            )}

            {/* 管理：需要管理员权限 */}
            {showAdminFeatures && (
              <div className="hidden md:flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1 shadow-sm shadow-black/20">
                <span className={toolbarGroupLabelClass}>管理</span>
                <button
                  onClick={() => setShowCreativePanel(true)}
                  className={`${toolbarActionClass} bg-white/5 hover:text-gold`}
                  title="管理：创作工具"
                  aria-label="创作工具"
                >
                  <Sparkles size={18} />
                </button>

                {/* Multi-select Toggle */}
                <button
                  onClick={toggleMultiSelectMode}
                  className={isMultiSelectMode ? toolbarActionActiveClass : `${toolbarActionClass} bg-white/5`}
                  title={isMultiSelectMode ? '管理：退出批量选择' : '管理：批量选择照片'}
                  aria-label={isMultiSelectMode ? '退出批量选择' : '批量选择照片'}
                  aria-pressed={isMultiSelectMode}
                >
                  <ListChecks size={18} />
                </button>

                {/* Refresh Button */}
                <button
                  onClick={() => refresh()}
                  disabled={isRefreshing}
                  className={`${toolbarActionClass} bg-white/5 ${isRefreshing ? 'opacity-50' : ''}`}
                  title="管理：刷新图库索引"
                  aria-label="刷新图库索引"
                >
                  <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
                </button>

                {/* Admin Panel Toggle */}
                <button
                  onClick={() => setShowAdmin(!showAdmin)}
                  className={showAdmin ? toolbarActionActiveClass : `${toolbarActionClass} bg-white/5`}
                  title="管理：打开管理面板"
                  aria-label="打开管理面板"
                  aria-pressed={showAdmin}
                >
                  <Settings size={18} />
                </button>
              </div>
            )}

            {isApiAvailable && (
              <button
                onClick={() => isAdmin ? void logout() : setShowLogin(true)}
                className={`${toolbarActionClass} ml-auto rounded-xl border border-white/10 bg-white/5 shadow-sm shadow-black/20 hover:text-gold`}
                title={isAdmin ? '退出管理员登录' : '管理员登录'}
                aria-label={isAdmin ? '退出管理员登录' : '管理员登录'}
              >
                {isAdmin ? <LogOut size={18} /> : <LogIn size={18} />}
              </button>
            )}
          </div>
        </div>

        {/* Categories Navigation */}
        <div className="border-t border-white/5 bg-black/20">
          <div className="max-w-7xl mx-auto px-3 md:px-6 py-2.5">
            {/* 妗岄潰绔細妯帓鎸夐挳 */}
            <div className="hidden md:flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => handleCategoryClick(cat)}
                  className={`text-sm font-medium transition-colors relative py-1 ${
                    currentCategory === cat ? 'text-gold' : 'text-gray-500 hover:text-white'
                  }`}
                >
                  {cat}
                  {stats?.categories && cat !== 'All' && (
                    <span className="ml-1 text-xs text-gray-600">
                      ({stats.categories[cat] || 0})
                    </span>
                  )}
                  {currentCategory === cat && <span className="absolute -bottom-1 left-0 right-0 h-0.5 bg-gold" />}
                </button>
              ))}
            </div>
            {/* 绉诲姩绔細涓嬫媺閫夋嫨鍣?*/}
            <div className="md:hidden relative">
              <button
                onClick={() => {
                  const el = document.getElementById('mobile-cat-dropdown');
                  if (el) el.classList.toggle('hidden');
                }}
                className="flex items-center gap-2 text-sm font-medium text-gold bg-white/5 rounded-lg px-3 py-2 w-full"
              >
                <span className="truncate">{currentCategory}</span>
                {stats?.categories && currentCategory !== 'All' && (
                  <span className="text-xs text-gray-500">({stats.categories[currentCategory] || 0})</span>
                )}
                <ChevronDown size={14} className="ml-auto text-gray-500 flex-shrink-0" />
              </button>
              <div
                id="mobile-cat-dropdown"
                className="hidden absolute top-full left-0 right-0 mt-1 bg-charcoal/95 backdrop-blur-md border border-white/10 rounded-lg shadow-xl z-50 max-h-60 overflow-y-auto"
              >
                {categories.map(cat => (
                  <button
                    key={cat}
                    onClick={() => {
                      handleCategoryClick(cat);
                      document.getElementById('mobile-cat-dropdown')?.classList.add('hidden');
                    }}
                    className={`w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center justify-between ${
                      currentCategory === cat
                        ? 'text-gold bg-gold/10'
                        : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span>{cat}</span>
                    {stats?.categories && cat !== 'All' && (
                      <span className="text-xs text-gray-600">{stats.categories[cat] || 0}</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Admin Panel - 鍙湪鏈湴鏄剧ず */}
      {showAdmin && showAdminFeatures && (
        <AdminPanel
          sources={sources}
          stats={stats}
          onAddSource={addSource}
          onRemoveSource={removeSource}
          onScanSource={scanSource}
          onRefresh={refresh}
          onReset={handleReset}
          isRefreshing={isRefreshing}
          isResetting={isResetting}
          onClose={() => setShowAdmin(false)}
        />
      )}

      {/* 3. Main Gallery Grid */}
      <main ref={galleryRef} id="gallery" className="flex-grow p-3 sm:p-4 md:p-6 lg:p-12 max-w-7xl mx-auto w-full min-h-[50vh]">
        {(error || actionError) && (
          <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm">
            {error || actionError}
            {error && <button onClick={() => void reload().catch(() => {})} className="ml-3 text-gold">重新加载</button>}
          </div>
        )}

        {viewMode === ViewMode.MAP ? (
          <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="animate-spin text-gold" /></div>}>
            <PhotoMapView query={query} revision={revision} isApiAvailable={isApiAvailable} savedView={savedMapView} onOpenPhoto={setMapPhoto} />
          </Suspense>
        ) : filteredPhotos.length === 0 && isLoadingMore ? (
          <div className="flex justify-center py-24"><Loader2 className="animate-spin text-gold" /></div>
        ) : filteredPhotos.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-600">
            <Search size={48} strokeWidth={1} className="mb-4 opacity-50"/>
            {searchResults !== null ? (
              <>
                <p>No photos found for "{searchQuery}"</p>
                <p className="text-sm text-gray-500 mt-2">
                  当前模式: {searchMode === 'fuzzy' ? '模糊搜索' : '语义搜索'}
                </p>
                <button 
                  onClick={clearSearch}
                  className="mt-4 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm transition-colors"
                >
                  清除搜索
                </button>
              </>
            ) : (
              <>
                <p>No photos found in this category.</p>
                {showAdminFeatures && (
                  <button 
                    onClick={() => refresh()}
                    className="mt-4 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm transition-colors"
                  >
                    Refresh Gallery
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            <VirtualPhotoGrid photos={filteredPhotos} mode={viewMode} renderPhoto={(photo, index) => (
                  <div 
                    key={photo.id} 
                    className={`break-inside-avoid relative group cursor-pointer rounded-md sm:rounded-sm overflow-hidden bg-charcoal shadow-lg transition-transform duration-500 hover:-translate-y-1 h-full ${
                      selectedPhotos.has(photo.id) ? 'ring-2 ring-gold ring-offset-2 ring-offset-obsidian' : ''
                    }`}
                    onClick={(e) => {
                      // 绉诲姩绔細绗竴娆＄偣鍑绘樉绀簅verlay锛岀浜屾鐐瑰嚮鎵撳紑lightbox
                      const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
                      if (isMobile && !isMultiSelectMode) {
                        if (mobileOverlayPhotoId !== photo.id) {
                          e.preventDefault();
                          setMobileOverlayPhotoId(photo.id);
                          return;
                        }
                        setMobileOverlayPhotoId(null);
                      }
                      if (isMultiSelectMode) {
                        togglePhotoSelection(photo.id);
                      } else {
                        setSelectedPhotoIndex(index);
                      }
                    }}
                    onMouseLeave={() => {
                      // 榧犳爣绂诲紑鏃舵竻闄ょЩ鍔ㄧoverlay
                      if (mobileOverlayPhotoId === photo.id) {
                        setMobileOverlayPhotoId(null);
                      }
                    }}
                  >
                    {/* Multi-select Checkbox */}
                    {isMultiSelectMode && (
                      <div 
                        className="absolute top-3 left-3 z-20"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePhotoSelection(photo.id);
                        }}
                      >
                        <div className={`w-6 h-6 rounded border-2 flex items-center justify-center transition-all ${
                          selectedPhotos.has(photo.id)
                            ? 'bg-gold border-gold'
                            : 'border-white/50 bg-black/30 hover:border-white'
                        }`}>
                          {selectedPhotos.has(photo.id) && <Check size={14} className="text-obsidian" />}
                        </div>
                      </div>
                    )}
                    
                    <ProtectedImage 
                      src={photo.thumbnail || photo.url} 
                      blurPlaceholder={photo.blurPlaceholder}
                      alt={photo.title}
                      className="h-full w-full"
                      aspectRatio={viewMode === ViewMode.GRID || viewMode === ViewMode.TIMELINE ? '1' : photo.dimensions ? `${photo.dimensions.width}/${photo.dimensions.height}` : '3/2'}

                    />
                    
                    {/* Hover/Tap Overlay Info */}
                    <div 
                      className={`absolute inset-0 bg-black/40 transition-opacity duration-300 flex flex-col justify-end p-4 md:p-6 pointer-events-none backdrop-blur-[2px] ${
                        mobileOverlayPhotoId === photo.id 
                          ? 'opacity-100' 
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <div className={`transform transition-transform duration-300 ${
                        mobileOverlayPhotoId === photo.id 
                          ? 'translate-y-0' 
                          : 'translate-y-4 group-hover:translate-y-0'
                      }`}>
                        <div className="flex justify-between items-end gap-3">
                           <div className="min-w-0">
                            <span className="inline-block px-2 py-1 bg-gold/90 text-obsidian text-[10px] font-bold uppercase tracking-widest mb-2 rounded-sm">
                              {photo.category}
                            </span>
                            <h3 className="text-lg md:text-xl font-serif text-white truncate">{photo.title}</h3>
                            <p className="text-xs text-gray-300 mt-1 truncate">{photo.location}</p>
                           </div>
                           <div className="text-white/60 text-xs flex flex-col items-end flex-shrink-0">
                              <span>{photo.date.split('-')[0]}</span>
                              <span className="text-[10px] opacity-70">{photo.date.substring(5)}</span>
                           </div>
                        </div>
                      </div>
                    </div>
                  </div>
            )} />
            <GalleryLoadMore hasMore={hasMore} loading={isLoadingMore} error={error} count={filteredPhotos.length} total={totalPhotos} loadMore={loadMore} />
          </>
        )}
      </main>

      {/* Multi-select Action Bar */}
      {isMultiSelectMode && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-charcoal/95 backdrop-blur-md border-t border-white/10 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
          <div className="max-w-7xl mx-auto flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="mr-auto inline-flex items-center gap-2 text-white font-medium sm:mr-2">
                <ListChecks size={18} className="text-gold" />
                {selectedPhotos.size} selected
              </span>
              <button
                onClick={selectAll}
                className="touch-manipulation inline-flex h-10 items-center gap-2 rounded-md bg-white/5 px-3 text-sm text-gold transition-colors hover:bg-white/10 hover:text-gold-light focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
              >
                <SquareCheckBig size={16} />
                Select All
              </button>
              <button
                onClick={deselectAll}
                className="touch-manipulation inline-flex h-10 items-center gap-2 rounded-md bg-white/5 px-3 text-sm text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
              >
                <Square size={16} />
                Deselect All
              </button>
            </div>
            
            <div className="flex items-center justify-end gap-2 sm:gap-3">
              <button
                onClick={() => {
                  setIsMultiSelectMode(false);
                  setSelectedPhotos(new Set());
                }}
                className="touch-manipulation inline-flex h-10 items-center gap-2 rounded-md px-3 text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 sm:px-4"
              >
                <X size={16} />
                Cancel
              </button>
              <button
                onClick={handleMultiDelete}
                disabled={selectedPhotos.size === 0}
                className="touch-manipulation inline-flex h-10 items-center gap-2 rounded-md bg-red-600 px-3 text-sm text-white transition-colors hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:cursor-not-allowed disabled:bg-red-600/50 sm:px-4 sm:text-base"
              >
                <Trash2 size={18} />
                <span className="hidden sm:inline">Delete Selected</span>
                <span className="sm:hidden">Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-white/5 bg-charcoal py-12 md:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-10 md:gap-12">
          
          <div className="text-center md:text-left space-y-4">
            <h2 className="text-2xl font-serif text-white">{appName}</h2>
            <p className="text-sm text-gray-500 max-w-xs leading-relaxed">
              Capturing moments of silence, chaos, and beauty in between. A visual journey by {photographerName}.
            </p>
            <div className="flex gap-4 justify-center md:justify-start pt-2">
               <button className={footerIconButtonClass} aria-label="Instagram" title="Instagram"><Instagram size={18}/></button>
               <button className={footerIconButtonClass} aria-label="Email" title="Email"><Mail size={18}/></button>
               <button className={footerIconButtonClass} aria-label="Camera" title="Camera"><Camera size={18}/></button>
            </div>
          </div>

          <div className="text-[10px] text-gray-600 uppercase tracking-widest text-center md:text-right space-y-2">
            <p>漏 {new Date().getFullYear()} {photographerName}. All Rights Reserved.</p>
            {stats && (
              <p>{stats.totalPhotos} Photos</p>
            )}
          </div>
        </div>
      </footer>

      {showLogin && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form onSubmit={login} className="w-full max-w-sm rounded-xl border border-white/10 bg-charcoal p-6 shadow-2xl">
            <div className="mb-5 flex items-center gap-3">
              <ShieldCheck className="text-gold" size={24} />
              <div><h2 className="text-lg font-semibold text-white">管理员登录</h2><p className="text-xs text-gray-500">密码与 Google Authenticator 动态码</p></div>
            </div>
            <label className="mb-3 block text-sm text-gray-300">管理员密码
              <input type="password" value={loginPassword} onChange={event => setLoginPassword(event.target.value)} autoComplete="current-password" required className="mt-1.5 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-white outline-none focus:border-gold" />
            </label>
            <label className="block text-sm text-gray-300">6 位动态码
              <input value={loginCode} onChange={event => setLoginCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required className="mt-1.5 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 tracking-[0.35em] text-white outline-none focus:border-gold" />
            </label>
            {loginError && <p className="mt-3 text-sm text-red-400">{loginError}</p>}
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => { setShowLogin(false); setLoginError(''); }} className="rounded-md px-3 py-2 text-sm text-gray-400 hover:text-white">取消</button>
              <button disabled={isLoggingIn} className="rounded-md bg-gold px-4 py-2 text-sm font-semibold text-obsidian disabled:opacity-60">{isLoggingIn ? '验证中…' : '登录'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox Modal */}
      {selectedPhotoIndex !== null && filteredPhotos[selectedPhotoIndex] && (
        <Lightbox
          photo={filteredPhotos[selectedPhotoIndex]}
          onClose={() => setSelectedPhotoIndex(null)}
          onNext={handleNext}
          onPrev={handlePrev}
          hasNext={selectedPhotoIndex < totalPhotos - 1}
          hasPrev={selectedPhotoIndex > 0}
          onDelete={showAdminFeatures ? handleDeletePhoto : undefined}
          onAIAnalysis={() => {
            setAiAnalysisPhoto(filteredPhotos[selectedPhotoIndex]);
            setShowAIAnalysis(true);
          }}
          onExifFrame={showRemoteTools ? () => {
            setExifFramePhoto(filteredPhotos[selectedPhotoIndex]);
          } : undefined}
          onPixelStretch={() => openPixelStretch(filteredPhotos[selectedPhotoIndex])}
        />
      )}

      {/* Slideshow Modal */}
      {mapPhoto && <Lightbox photo={mapPhoto} onClose={() => setMapPhoto(null)} onNext={() => {}} onPrev={() => {}}
        hasNext={false} hasPrev={false}
        onDelete={showAdminFeatures ? async id => { await handleDeletePhoto(id); setMapPhoto(null); } : undefined}
        onAIAnalysis={showRemoteTools ? () => { setAiAnalysisPhoto(mapPhoto); setShowAIAnalysis(true); } : undefined}
        onExifFrame={() => setExifFramePhoto(mapPhoto)}
        onPixelStretch={() => openPixelStretch(mapPhoto)} />}
      {showSlideshow && (
        <Slideshow
          photos={slideshowPhotos}
          initialIndex={slideshowIndex}
          onClose={() => {
            setShowSlideshow(false);
            setSlideshowPhotos([]);
            setHomeIdleSeconds(0); // 鍏抽棴骞荤伅鐗囧悗閲嶇疆绌洪棽璁℃椂
          }}
        />
      )}

      {/* AI Analysis Panel */}
      {showAIAnalysis && (
        <AIAnalysisPanel
          photo={aiAnalysisPhoto}
          onClose={() => setShowAIAnalysis(false)}
          allowSettings={showAdminFeatures}
        />
      )}

      {showCreativePanel && (
        <CreativePanel
          onClose={() => setShowCreativePanel(false)}
        />
      )}

      {stretchSession && (
        <PixelStretchPanel {...stretchSession} onClose={() => setStretchSession(null)} />
      )}

      {exifFramePhoto && (
        <ExifFramePanel
          photo={exifFramePhoto}
          onClose={() => setExifFramePhoto(undefined)}
        />
      )}

    </div>
  );
};

export default App;
