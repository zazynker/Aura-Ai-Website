import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Heart, Share2, Crown, Plus, Check, Loader2, Workflow, Eye } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Template } from '../types';
import { Modal } from '../components/ui/Modal';
import { Button } from '../components/ui/Button';
import { fetchPublishedTemplates } from '../utils/templatePublicApi';
import { AuthGateModal } from '../components/AuthGateModal';
import type { RealTemplateDetail } from '../utils/templateDetailApi';
import type { QuickUseInputValues } from '../components/template/TemplateExperienceModal';
import {
  cancelQuickUseRun,
  dismissQuickUseRun,
  isQuickUseRunBusy,
  setQuickUseRunPresented,
  startQuickUseRun,
  useQuickUseRun,
} from '../utils/quickUseRunManager';
import { fetchUserCredits, getUserGenerationCount } from '../utils/api';
import { GENERIC_VIDEO_SOURCE_CANDIDATE, GENERIC_VIDEO_TEMPLATE_ID, GENERIC_VIDEO_TEMPLATE_SLUG } from '../utils/genericVideoTemplate';
import { CREEM_REVIEW_ONLY_VIDEO_EDIT } from '../utils/reviewAvailability';
import { readVideoDuration } from '../utils/videoDuration';
import { supabase } from '../utils/supabase';
import {
  clearQuickUseGuestDraft,
  claimQuickUseCheckout,
  loadQuickUseGuestDraft,
  saveQuickUseGuestDraft,
  type QuickUseGuestDraft,
} from '../utils/quickUseGuestDraft';
import { trackAuthFunnelEvent } from '../utils/authFunnelAnalytics';

const TemplateExperienceModal = React.lazy(() => import('../components/template/TemplateExperienceModal').then((module) => ({
  default: module.TemplateExperienceModal,
})));

const getHomeColumnCount = (): number => {
  if (typeof window === 'undefined') return 5;
  if (window.innerWidth >= 1280) return 5;
  if (window.innerWidth >= 1024) return 4;
  if (window.innerWidth >= 768) return 3;
  return 2;
};

const HOME_PAGE_SIZE = 24;

// Lazy loading image component with skeleton - 使用 aspect-ratio 防止跳动
const LazyImage = ({
  src,
  alt,
  className,
  width,
  height
}: {
  src: string;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
}) => {

  const [isLoaded, setIsLoaded] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [intrinsicAspectRatio, setIntrinsicAspectRatio] = useState<number | null>(null);
  const imgRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsLoaded(false);
    setIntrinsicAspectRatio(null);
  }, [src]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '100px' }
    );

    if (imgRef.current) {
      observer.observe(imgRef.current);
    }

    return () => observer.disconnect();
  }, []);

  // 计算 aspect-ratio，如果有宽高则使用，否则用默认值
  const aspectRatio = intrinsicAspectRatio || (width && height ? width / height : 3 / 4);

  return (
    <div
      ref={imgRef}
      className="relative w-full"
      style={{ aspectRatio }}
    >
      {/* Skeleton placeholder */}
      {!isLoaded && (
        <div className="absolute inset-0 bg-slate-200 dark:bg-slate-700 animate-pulse rounded-2xl" />
      )}
      {/* Actual image */}
      {isInView && (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={(event) => {
            const image = event.currentTarget;
            if (image.naturalWidth && image.naturalHeight) {
              setIntrinsicAspectRatio(image.naturalWidth / image.naturalHeight);
            }
            setIsLoaded(true);
          }}
          className={`absolute inset-0 w-full h-full object-cover ${className} ${isLoaded ? 'opacity-100' : 'opacity-0'} transition-opacity duration-300`}
        />
      )}
    </div>
  );
};

const LazyWorkflowVideo = ({
  videoUrl,
  posterUrl,
  width,
  height,
}: {
  videoUrl: string;
  posterUrl: string;
  width?: number;
  height?: number;
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [intrinsicAspectRatio, setIntrinsicAspectRatio] = useState<number | null>(null);

  useEffect(() => {
    setShouldLoad(false);
    setIntrinsicAspectRatio(null);
    // Let the video element request its poster when it is near the viewport.
    // Creating a new Image here caused every off-screen workflow to request
    // its poster immediately, duplicating work on mobile connections.
  }, [posterUrl, videoUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!('IntersectionObserver' in window)) {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShouldLoad(true);
        observer.disconnect();
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  const aspectRatio = intrinsicAspectRatio || (width && height ? width / height : 3 / 4);

  return (
    <div className="relative w-full overflow-hidden" style={{ aspectRatio }}>
      <video
        ref={videoRef}
        src={shouldLoad ? videoUrl : undefined}
        poster={posterUrl}
        autoPlay={shouldLoad}
        loop
        muted
        playsInline
        preload="none"
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (video.videoWidth && video.videoHeight) {
            setIntrinsicAspectRatio(video.videoWidth / video.videoHeight);
          }
        }}
        className="absolute inset-0 h-full w-full object-cover transform transition-transform duration-700 group-hover:scale-105"
      />
    </div>
  );
};


const TemplateCardItem: React.FC<{
  t: Template;
  onClick: () => void;
  onView: () => void;
  onUse: () => void;
  onAction: (e: React.MouseEvent, type: 'share' | 'collect', t: Template) => void;
  user: any;
}> = ({
  t,
  onClick,
  onView,
  onUse,
  onAction,
  user
}) => {
  const handleUseWorkflow = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUse();
  };

  const handleViewDetails = (e: React.MouseEvent) => {
    e.stopPropagation();
    onView();
  };

  return (
    <div
      onClick={(e) => {
        if (t.isWorkflow && t.isQuickUseTemplate) {
          handleUseWorkflow(e);
          return;
        }
        if (t.isWorkflow) handleViewDetails(e);
        else onClick();
      }}
      className="group relative break-inside-avoid rounded-2xl overflow-hidden cursor-pointer bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/5 hover:border-purple-500/30 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-purple-900/10"
    >
      <div className="relative">
        {t.videoUrl ? (
          <LazyWorkflowVideo
            videoUrl={t.videoUrl}
            posterUrl={t.thumbUrl || t.imageUrl}
            width={t.width}
            height={t.height}
          />
        ) : (
          <LazyImage
            src={t.thumbUrl || t.imageUrl}
            alt={t.name}
            width={t.width}
            height={t.height}
            className="transform transition-transform duration-700 group-hover:scale-105"
          />
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/90 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

        {t.isWorkflow && (
          <div className="absolute top-3 left-3 z-20">
            <span className="flex items-center gap-1 text-[10px] font-medium text-purple-200 bg-purple-500/20 px-1.5 py-0.5 rounded backdrop-blur-md border border-purple-500/30 uppercase">
              <Workflow className="w-3 h-3" />
              {t.isQuickUseTemplate ? 'Template' : 'Workflow'}
            </span>
          </div>
        )}

        {t.isPro && (
          <div className="absolute top-3 right-3 z-20">
            <div className="px-2 py-1 rounded-md bg-gradient-to-r from-purple-600 to-pink-600 shadow-lg flex items-center gap-1.5">
              <Crown className="w-3 h-3 text-white" />
              <span className="text-[10px] font-bold text-white uppercase tracking-wider">Pro</span>
            </div>
          </div>
        )}

        {!t.isWorkflow && (
          <>
            <div className="absolute top-3 left-3 flex flex-col gap-2 opacity-0 group-hover:opacity-100 transition-all duration-300 -translate-x-4 group-hover:translate-x-0 z-10">
              <button
                onClick={(e) => onAction(e, 'collect', t)}
                className="p-2 rounded-full glass-panel hover:bg-white text-slate-900 dark:text-white hover:text-pink-500 transition-colors"
              >
                <Heart className="w-4 h-4" />
              </button>
              <button
                onClick={(e) => onAction(e, 'share', t)}
                className="p-2 rounded-full glass-panel hover:bg-white text-slate-900 dark:text-white hover:text-blue-500 transition-colors"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>

            <div className="absolute bottom-3 left-0 right-0 flex justify-center opacity-0 group-hover:opacity-100 translate-y-4 group-hover:translate-y-0 transition-all duration-300 z-10">
              <div
                onClick={(event) => {
                  event.stopPropagation();
                  onClick();
                }}
                className="flex items-center gap-2 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 px-4 py-2.5 rounded-xl shadow-lg shadow-purple-900/30 hover:shadow-purple-900/50 hover:scale-105 transition-all duration-200 cursor-pointer pointer-events-auto"
              >
                <svg className="w-4 h-4 text-white shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                <span className="text-sm font-medium text-white whitespace-nowrap">Replace with my product</span>
              </div>
            </div>
          </>
        )}

        {/* Quick-use templates: tapping the cover opens Quick Use directly.
            The View / Use buttons stay reachable on touch and appear on hover from md upwards. */}
        {t.isWorkflow && t.isQuickUseTemplate && (
          <div
            className="absolute bottom-0 left-0 right-0 p-4 pt-12 bg-gradient-to-t from-slate-900/90 via-slate-900/60 to-transparent flex flex-row items-end justify-center md:justify-between z-20 transition-all duration-300 opacity-100 pointer-events-auto md:translate-y-2 md:group-hover:translate-y-0"
          >
            <div className="hidden md:flex flex-col min-w-0 pr-2">
              <h3 className="text-white font-bold text-sm line-clamp-1">{t.name}</h3>
            </div>

            <div className="flex shrink-0 gap-2 transition md:opacity-0 md:group-hover:opacity-100">
              <button onClick={handleViewDetails} className="flex items-center gap-1 rounded-lg bg-white/90 px-3.5 py-2.5 text-xs font-semibold text-slate-900 shadow hover:bg-white md:px-2.5 md:py-2 md:text-[11px]"><Eye className="h-3.5 w-3.5" />View</button>
              <button onClick={handleUseWorkflow} className="rounded-lg bg-gradient-to-r from-purple-600 to-pink-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-purple-500/25 hover:scale-105 md:px-3 md:py-2 md:text-[11px]">Use</button>
            </div>
          </div>
        )}

        {/* Plain workflows: no button at all — tapping the cover opens the detail view. */}
        {t.isWorkflow && !t.isQuickUseTemplate && (
          <div className="hidden md:flex absolute bottom-0 left-0 right-0 p-4 pt-12 bg-gradient-to-t from-slate-900/90 via-slate-900/60 to-transparent flex-col z-20 translate-y-2 group-hover:translate-y-0 transition-all duration-300">
            <h3 className="text-white font-bold text-sm line-clamp-1">{t.name}</h3>
          </div>
        )}
      </div>
    </div>
  );
};

interface HomeProps {
  onGuestTemplateClick?: () => void;
  backdrop?: boolean;
}

export const Home: React.FC<HomeProps> = ({ onGuestTemplateClick, backdrop = false }) => {
  const navigate = useNavigate();
  const { browsing, saveBrowsingState, addToast, user, updateUser, collections, addToCollection, createCollection } = useStore();

  // State
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMoreTemplates, setHasMoreTemplates] = useState(true);
  const [selectedTemplateForModal, setSelectedTemplateForModal] = useState<Template | null>(null);
  const [modalType, setModalType] = useState<'share' | 'collect' | 'upgrade' | 'auth' | null>(null);
  const [experienceMode, setExperienceMode] = useState<'view' | 'use' | null>(null);
  const [experienceDetail, setExperienceDetail] = useState<RealTemplateDetail | null>(null);
  const [experienceLoading, setExperienceLoading] = useState(false);
  const [experienceError, setExperienceError] = useState<string | null>(null);
  const [restoredQuickUseValues, setRestoredQuickUseValues] = useState<QuickUseInputValues | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [creemCredits, setCreemCredits] = useState<number | null>(null);
  const [creemBalanceError, setCreemBalanceError] = useState<string | null>(null);
  const [returnedCheckout, setReturnedCheckout] = useState<QuickUseGuestDraft | null>(null);
  const creemCheckoutUiEnabled = import.meta.env.VITE_CREEM_CHECKOUT_ENABLED === 'true';
  const quickUseSubmitRef = useRef(false);

  // The run itself lives outside this component. Home renders it while its
  // modal is open; the app-wide dock renders it everywhere else, so leaving
  // this page no longer loses the generation or its result.
  const { run: activeRun } = useQuickUseRun();
  const executionProgress = activeRun?.progress ?? null;

  // Create Collection State inside Modal
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');

  const [columnCount, setColumnCount] = useState(getHomeColumnCount);
  const experienceRequestRef = useRef(0);

  // Claim the run while this modal is showing it, and hand it back on unmount —
  // which is what makes the dock appear the instant the user navigates away.
  useEffect(() => {
    setQuickUseRunPresented(Boolean(experienceMode));
    return () => setQuickUseRunPresented(false);
  }, [experienceMode]);

  const mapTemplate = (row: Awaited<ReturnType<typeof fetchPublishedTemplates>>[number]): Template => {
    const isWorkflow = row.template_kind.startsWith('workflow_');
    const originalCoverUrl = row.cover_url || row.preview_url || '';
    const isVideoCover = isWorkflow && (
      row.cover_type === 'video'
      || /\.(mp4|webm|mov|m4v)(?:$|[?#])/i.test(originalCoverUrl)
    );
    const poster = row.thumb_url || row.image_url || '';
    const cover = isVideoCover
      ? poster
      : row.thumb_url || row.cover_url || row.image_url || '';
    return {
      id: row.id,
      slug: row.slug,
      name: row.display_name || row.name,
      imageUrl: cover,
      thumbUrl: row.thumb_url || undefined,
      videoUrl: isVideoCover ? originalCoverUrl || undefined : undefined,
      category: row.category || (isWorkflow ? 'Workflow' : 'Other'),
      tags: row.tags || [],
      isPro: Boolean(row.is_pro),
      scene: row.scene || undefined,
      model: row.model || undefined,
      mood: row.mood || undefined,
      holiday: row.holiday || undefined,
      width: row.width || 896,
      height: row.height || 1344,
      isWorkflow,
      isQuickUseTemplate: Boolean(row.has_quick_use),
      publishedAt: row.published_at || undefined,
    };
  };

  const loadTemplatePage = async (offset: number, append: boolean) => {
    if (append && (loadingMore || !hasMoreTemplates)) return;
    if (append) setLoadingMore(true);
    else setLoading(true);

    try {
      const rows = await fetchPublishedTemplates(HOME_PAGE_SIZE, offset);
      const mapped = rows.map(mapTemplate);
      setTemplates((current) => append ? [...current, ...mapped] : mapped);
      setHasMoreTemplates(rows.length === HOME_PAGE_SIZE);
    } catch (err) {
      console.error('Unexpected error:', err);
      addToast('error', 'Failed to load published templates. Please refresh.');
      if (!append) setTemplates([]);
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  };

  useEffect(() => {
    void loadTemplatePage(0, false);
  }, [addToast, user?.id, user?.name]);

  // Restore scroll position
  useEffect(() => {
    if (!backdrop) window.scrollTo(0, browsing.scrollY);
  }, []);

  useEffect(() => {
    let animationFrame = 0;
    const updateColumnCount = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        setColumnCount(getHomeColumnCount());
      });
    };
    window.addEventListener('resize', updateColumnCount);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', updateColumnCount);
    };
  }, []);

  const filteredTemplates = templates.filter((template) => template.id !== GENERIC_VIDEO_TEMPLATE_ID);
  const workflowTemplates = filteredTemplates
    .filter((template) => template.isWorkflow)
    .sort((left, right) => {
      const rightTime = right.publishedAt ? Date.parse(right.publishedAt) : 0;
      const leftTime = left.publishedAt ? Date.parse(left.publishedAt) : 0;
      return rightTime - leftTime;
    });
  const standardTemplates = filteredTemplates.filter((template) => !template.isWorkflow);
  const masonryColumns = useMemo(() => {
    const columns = Array.from({ length: columnCount }, () => [] as Template[]);
    [...workflowTemplates, ...standardTemplates].forEach((template, index) => {
      columns[index % columnCount].push(template);
    });
    return columns;
  }, [columnCount, standardTemplates, workflowTemplates]);

  const handleTemplateClick = (t: Template) => {
    if (!user) {
      saveBrowsingState({
        scrollY: window.scrollY,
        lastViewedTemplate: t.id,
      });
      onGuestTemplateClick?.();
      return;
    }

    // Pro Permission Check
    const isProUser = user?.plan === 'Pro' || user?.plan === 'Enterprise';
    if (user && t.isPro && !isProUser) {
      setModalType('upgrade');
      return;
    }

    saveBrowsingState({ scrollY: window.scrollY, lastViewedTemplate: t.id });

    if (t.isWorkflow) {
      navigate('/templates/' + (t.slug || t.id));
      return;
    }

    // Navigate to Modify with template as initial image
    navigate('/modify', {
      state: {
        initialImage: t.imageUrl,
        initialImageSource: { templateId: t.id, templateName: t.name }
      }
    });
  };

  const canUseProTemplate = (template: Template): boolean => {
    if (!template.isPro) return true;
    return user?.plan === 'Pro' || user?.plan === 'Enterprise';
  };

  const openTemplateExperience = (
    template: Template,
    mode: 'view' | 'use',
    initialValues: QuickUseInputValues | null = null,
  ) => {
    if (isQuickUseRunBusy()) {
      addToast('info', 'Your current Template generation is still running.');
      return;
    }
    if (!template.isQuickUseTemplate) {
      handleTemplateClick(template);
      return;
    }
    if (mode === 'use' && !canUseProTemplate(template)) {
      setSelectedTemplateForModal(template);
      setModalType('upgrade');
      return;
    }
    setSelectedTemplateForModal(template);
    setRestoredQuickUseValues(initialValues);
    setExperienceMode(mode);
    setExperienceDetail(null);
    setExperienceError(null);
    setExperienceLoading(true);
    dismissQuickUseRun();
    const requestId = experienceRequestRef.current + 1;
    experienceRequestRef.current = requestId;
    saveBrowsingState({ scrollY: window.scrollY, lastViewedTemplate: template.id });
    void import('../utils/templateDetailApi')
      .then(({ fetchPublicTemplateDetail }) => fetchPublicTemplateDetail(template.slug || template.id))
      .then((detail) => {
        if (experienceRequestRef.current === requestId) setExperienceDetail(detail);
      })
      .catch((detailError) => {
        if (experienceRequestRef.current === requestId) {
          setExperienceError(detailError instanceof Error ? detailError.message : 'Could not load this template.');
        }
      })
      .finally(() => {
        if (experienceRequestRef.current === requestId) setExperienceLoading(false);
      });
  };

  useEffect(() => {
    if (backdrop || !user) return;
    let cancelled = false;
    void loadQuickUseGuestDraft().then((draft) => {
      if (cancelled || !draft || (draft.userId && draft.userId !== user.id)) return;
      trackAuthFunnelEvent('quick_use_restored', { entryContext: 'quick-use' });
      openTemplateExperience(draft.template, 'use', draft.values);
      if (draft.checkout?.id === new URLSearchParams(window.location.search).get('checkout_id')) {
        setReturnedCheckout(draft);
      }
    });
    return () => { cancelled = true; };
  }, [user?.id]);

  useEffect(() => {
    if (!user || !experienceMode) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) throw new Error('Sign in again to check your generation credits.');
        const response = await fetch('/api/creem-billing', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!response.ok) throw new Error(`Generation balance could not be checked (${response.status}).`);
        const result = await response.json();
        if (!Number.isSafeInteger(result.credits) || result.credits < 0) throw new Error('Generation balance response was invalid.');
        if (!cancelled) {
          setCreemCredits(result.credits);
          setCreemBalanceError(null);
        }
      } catch {
        if (!cancelled) setCreemBalanceError('Could not load Creem generation credits. Refresh and try again.');
      }
    };
    setCreemCredits(null);
    setCreemBalanceError(null);
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    // Checkout grants credits asynchronously. Keep the restored Quick Use offer
    // in sync when the customer returns from Creem without forcing a reload.
    const interval = window.setInterval(refreshWhenVisible, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [user?.id, selectedTemplateForModal?.id, experienceMode]);


  // Closing no longer has to argue with a running generation: the dock picks it
  // up, so the user can close this and keep browsing without losing anything.
  const closeTemplateExperience = () => {
    setReturnedCheckout(null);
    experienceRequestRef.current += 1;
    setExperienceMode(null);
    setExperienceDetail(null);
    setExperienceError(null);
    setExperienceLoading(false);
    setRestoredQuickUseValues(null);
    if (user) void clearQuickUseGuestDraft();
  };

  const switchExperienceToUse = () => {
    if (!selectedTemplateForModal) return;
    if (!canUseProTemplate(selectedTemplateForModal)) {
      closeTemplateExperience();
      setModalType('upgrade');
      return;
    }
    setExperienceMode('use');
  };

  const handleQuickUseInsufficientCredits = async (values: QuickUseInputValues) => {
    if (!user || !selectedTemplateForModal) return;
    await saveQuickUseGuestDraft(selectedTemplateForModal, values, { userId: user.id });
    const { data } = await fetchUserCredits();
    if (data) updateUser({ credits: data.credits, welcomeGiftEligible: data.welcomeGiftEligible,
      welcomeGiftRedeemed: data.welcomeGiftRedeemed });
    navigate('/pricing');
  };

  const handleQuickUsePayPerUse = async (values: QuickUseInputValues) => {
    if (!user || !selectedTemplateForModal || !experienceDetail || paymentBusy) return;
    if (CREEM_REVIEW_ONLY_VIDEO_EDIT && selectedTemplateForModal.id !== GENERIC_VIDEO_TEMPLATE_ID) {
      setExperienceError('This template is temporarily view-only while its billing is updated.');
      return;
    }
    const video = values[GENERIC_VIDEO_SOURCE_CANDIDATE];
    const isGenericVideo = selectedTemplateForModal.id === GENERIC_VIDEO_TEMPLATE_ID;
    if (!isGenericVideo && !experienceDetail?.singleGenerationQuote) return;
    if (isGenericVideo && !(video instanceof File)) {
      setExperienceError('Upload your original video before checkout.');
      return;
    }
    setPaymentBusy(true);
    setExperienceError(null);
    try {
      const requestId = crypto.randomUUID();
      const checkoutRequest = isGenericVideo && video instanceof File
        ? { kind: 'video', sourceSeconds: await readVideoDuration(video) }
        : { kind: 'template_video', templateId: selectedTemplateForModal.id, versionId: experienceDetail?.versionId };
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sign in before checkout.');
      const response = await fetch('/api/creem-billing', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checkoutRequest, requestId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Checkout is unavailable.');
      if (typeof result.checkoutId !== 'string' || !Number.isSafeInteger(result.credits) || result.credits <= 0) {
        throw new Error('The payment provider returned incomplete checkout details.');
      }
      const checkoutUrl = new URL(result.checkoutUrl);
      if (checkoutUrl.protocol !== 'https:' || !checkoutUrl.hostname.endsWith('.creem.io')) {
        throw new Error('The payment provider returned an invalid checkout link.');
      }
      await saveQuickUseGuestDraft(selectedTemplateForModal, values, {
        userId: user.id, requirePersistence: true,
        checkout: { id: result.checkoutId, requestId, versionId: experienceDetail.versionId, credits: result.credits },
      });
      window.location.assign(checkoutUrl.toString());
    } catch (error) {
      setExperienceError(error instanceof Error ? error.message : 'Checkout is unavailable.');
      setPaymentBusy(false);
    }
  };

  const handleQuickUseGenerate = async (values: QuickUseInputValues, estimatedCredits: number) => {
    if (CREEM_REVIEW_ONLY_VIDEO_EDIT && selectedTemplateForModal?.id !== GENERIC_VIDEO_TEMPLATE_ID) {
      setExperienceError('This template is temporarily view-only while its billing is updated.');
      return;
    }
    if (quickUseSubmitRef.current || paymentBusy) return;
    if (!user) {
      if (!selectedTemplateForModal) return;
      await saveQuickUseGuestDraft(selectedTemplateForModal, values);
      trackAuthFunnelEvent('quick_use_auth_requested', { entryContext: 'quick-use' });
      sessionStorage.setItem('postAuthDestination', '/');
      sessionStorage.setItem('authEntryContext', 'quick-use');
      navigate('/login', {
        state: { from: '/', authContext: 'quick-use' },
      });
      return;
    }
    if (!selectedTemplateForModal || !experienceDetail) return;
    if (estimatedCredits > 0 && (creemCredits === null || creemBalanceError)) {
      setExperienceError(creemBalanceError || 'Checking Creem generation credits. Please try again shortly.');
      return;
    }
    if (creemCredits !== null && creemCredits < estimatedCredits) {
      await handleQuickUseInsufficientCredits(values);
      return;
    }
    setExperienceError(null);
    quickUseSubmitRef.current = true;
    try {
      let showWelcomeGiftOnCompletion = false;
      if (user.welcomeGiftEligible && !user.welcomeGiftRedeemed) {
        const generationCount = await getUserGenerationCount();
        showWelcomeGiftOnCompletion = !generationCount.error && generationCount.count === 0;
      }
      const runPromise = startQuickUseRun({
        templateId: selectedTemplateForModal.id,
        templateRouteKey: selectedTemplateForModal.slug || selectedTemplateForModal.id,
        templateName: selectedTemplateForModal.name,
        coverUrl: selectedTemplateForModal.thumbUrl || selectedTemplateForModal.imageUrl,
        userId: user.id,
        userPlan: user.plan,
        totalSteps: experienceDetail.steps.length,
        values: values as Parameters<typeof startQuickUseRun>[0]['values'],
        showWelcomeGiftOnCompletion,
      });
      setRestoredQuickUseValues(null);
      void clearQuickUseGuestDraft();
      await runPromise;
      // Toasts, credits and history are handled by the dock, which outlives
      // this page and is still mounted whenever a run finishes.
    } catch (executionError) {
      if (executionError instanceof Error && executionError.name === 'QuickUseCancelledError') {
        setExperienceError(null);
        return;
      }
      const message = executionError instanceof Error ? executionError.message : 'Template generation failed.';
      if (/insufficient credits?/i.test(message)) {
        await handleQuickUseInsufficientCredits(values);
        return;
      }
      setExperienceError(message);
    } finally {
      quickUseSubmitRef.current = false;
    }
  };

  useEffect(() => {
    const checkout = returnedCheckout?.checkout;
    if (!checkout || !user || returnedCheckout.userId !== user.id || !experienceDetail || !experienceMode) return;
    if (experienceDetail.id !== returnedCheckout.template.id || experienceDetail.versionId !== checkout.versionId) {
      setReturnedCheckout(null);
      return;
    }
    if (creemCredits === null || creemCredits < checkout.credits || creemBalanceError) return;

    const controller = new AbortController();
    let interval: number;
    let checking = false;
    const verifyAndStart = async () => {
      if (checking || controller.signal.aborted) return;
      checking = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== user.id || controller.signal.aborted) return;
        const response = await fetch('/api/creem-billing', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'video_checkout_status', checkoutId: checkout.id, requestId: checkout.requestId }),
          signal: controller.signal,
        });
        if (!response.ok || (await response.json()).completed !== true || controller.signal.aborted) return;
        if (!(await claimQuickUseCheckout(user.id, checkout.id))) {
          setReturnedCheckout(null);
          return;
        }
        if (controller.signal.aborted) return;
        window.clearInterval(interval);
        setReturnedCheckout(null);
        void handleQuickUseGenerate(returnedCheckout.values, checkout.credits);
      } catch (error) {
        if (!controller.signal.aborted) console.warn('Could not confirm Quick Use payment:', error);
      } finally {
        checking = false;
      }
    };
    interval = window.setInterval(verifyAndStart, 3000);
    void verifyAndStart();
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [returnedCheckout, user?.id, experienceDetail, experienceMode, creemCredits, creemBalanceError]);

  useEffect(() => {
    if (!returnedCheckout) return;
    const timeout = window.setTimeout(() => {
      setReturnedCheckout(null);
      addToast('info', 'Automatic start is still waiting for payment confirmation. Refresh to retry, or use your credits once they appear.');
    }, 90_000);
    return () => window.clearTimeout(timeout);
  }, [returnedCheckout]);

  const handleAction = (e: React.MouseEvent, type: 'share' | 'collect', t: Template) => {
    e.stopPropagation();

    // Login Check for Collection
    if (type === 'collect' && !user) {
      saveBrowsingState({
        intendedDestination: '/' // Stay on home if they just wanted to collect
      });
      setModalType('auth');
      return;
    }

    setSelectedTemplateForModal(t);
    setModalType(type);
    setIsCreatingCollection(false); // Reset creation state
    setNewCollectionName('');
  };

  const handleAddToCollection = (collectionId: string) => {
    if (selectedTemplateForModal) {
      addToCollection(collectionId, selectedTemplateForModal.id);
      setModalType(null);
    }
  };

  const handleCreateCollection = () => {
    if (newCollectionName.trim()) {
      createCollection(newCollectionName.trim());
      setNewCollectionName('');
      setIsCreatingCollection(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!selectedTemplateForModal) return;
    const routeKey = selectedTemplateForModal.slug || selectedTemplateForModal.id;
    const shareUrl = `${window.location.origin}/#/templates/${routeKey}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      addToast('success', 'Template link copied.');
      setModalType(null);
    } catch {
      addToast('error', 'Could not copy the template link.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-300">

      <div className="pt-20 px-4 md:px-8 pb-12">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-purple-500" />
          </div>
        ) : (
        <>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 items-start gap-4 max-w-[1600px] mx-auto">
          {masonryColumns.map((column, columnIndex) => (
            <div key={`template-column-${columnIndex}`} className="min-w-0 space-y-4">
              {columnIndex === 0 && (
                <button
                  type="button"
                  onClick={() => openTemplateExperience({
                    id: GENERIC_VIDEO_TEMPLATE_ID,
                    slug: GENERIC_VIDEO_TEMPLATE_SLUG,
                    name: 'Edit Your Video',
                    imageUrl: '',
                    category: 'Video',
                    tags: [],
                    isPro: false,
                    isWorkflow: true,
                    isQuickUseTemplate: true,
                  }, 'use')}
                  className="group flex aspect-[3/4] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-purple-300 bg-purple-50/70 px-5 text-center transition hover:-translate-y-1 hover:border-purple-500 hover:shadow-xl dark:border-purple-500/40 dark:bg-purple-500/10"
                >
                  <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-purple-600 text-white transition group-hover:scale-110"><Plus className="h-8 w-8" /></span>
                  <span className="text-base font-semibold text-slate-900 dark:text-white">Swap your pet in any video.</span>
                  <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">4-15s</span>
                </button>
              )}
              {column.map((t) => (
                <TemplateCardItem
                  key={t.id}
                  t={t}
                  onClick={() => t.isQuickUseTemplate
                    ? openTemplateExperience(t, 'view')
                    : handleTemplateClick(t)}
                  onView={() => openTemplateExperience(t, 'view')}
                  onUse={() => openTemplateExperience(t, 'use')}
                  onAction={handleAction}
                  user={user}
                />
              ))}
            </div>
          ))}
        </div>
        {hasMoreTemplates && (
          <div className="flex justify-center pt-10">
            <Button
              variant="secondary"
              onClick={() => void loadTemplatePage(templates.length, true)}
              disabled={loadingMore}
            >
              {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Load more templates'}
            </Button>
          </div>
        )}
        </>
        )}
      </div>

      {/* Share Modal */}
      <Modal isOpen={modalType === 'share'} onClose={() => setModalType(null)} title="Share Template">
        <div className="space-y-4">
           <p className="text-slate-600 dark:text-slate-300 text-sm">Share this style with your team or social networks.</p>
           <div className="flex gap-2">
             <input
               readOnly
               value={selectedTemplateForModal
                 ? `${window.location.origin}/#/templates/${selectedTemplateForModal.slug || selectedTemplateForModal.id}`
                 : ''}
               className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-600 dark:text-slate-400"
             />
             <Button size="sm" onClick={() => void handleCopyShareLink()}>Copy</Button>
           </div>
        </div>
      </Modal>

      {/* Collection Modal */}
      <Modal isOpen={modalType === 'collect'} onClose={() => setModalType(null)} title="Add to Collection">
        <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
           {collections.map(col => {
             const isAdded = col.imageIds.includes(selectedTemplateForModal?.id || '');
             return (
              <button
                key={col.id}
                onClick={() => handleAddToCollection(col.id)}
                className="w-full text-left px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/5 hover:border-purple-500/50 transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                   <div className="w-8 h-8 rounded bg-white dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-white/5">
                     <Heart className={`w-4 h-4 ${isAdded ? 'text-pink-500 fill-pink-500' : 'text-slate-400 dark:text-slate-500'}`} />
                   </div>
                   <span className="text-slate-700 dark:text-slate-200 text-sm">{col.name}</span>
                </div>
                {isAdded && <Check className="w-4 h-4 text-green-400" />}
              </button>
             );
           })}

           {!isCreatingCollection ? (
             <button
               onClick={() => setIsCreatingCollection(true)}
               className="w-full py-3 text-sm text-center text-purple-600 dark:text-purple-400 hover:text-purple-500 dark:hover:text-purple-300 mt-2 border border-dashed border-purple-500/30 rounded-xl hover:bg-purple-50 dark:hover:bg-purple-500/10 transition-colors flex items-center justify-center gap-2"
              >
               <Plus className="w-4 h-4" /> Create New Collection
             </button>
           ) : (
             <div className="mt-2 p-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-white/10 animate-in fade-in slide-in-from-top-2">
                <input
                  autoFocus
                  type="text"
                  value={newCollectionName}
                  onChange={e => setNewCollectionName(e.target.value)}
                  placeholder="Collection Name..."
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white mb-2 focus:ring-1 focus:ring-purple-500 outline-none"
                  onKeyDown={e => e.key === 'Enter' && handleCreateCollection()}
                />
                <div className="flex gap-2">
                   <Button size="sm" variant="gradient" className="flex-1" onClick={handleCreateCollection}>Create</Button>
                   <Button size="sm" variant="secondary" className="flex-1" onClick={() => setIsCreatingCollection(false)}>Cancel</Button>
                </div>
             </div>
           )}
        </div>
      </Modal>

      {/* Upgrade Modal */}
      <Modal isOpen={modalType === 'upgrade'} onClose={() => setModalType(null)} title="🔒 Pro Feature">
         <div className="flex flex-col items-center text-center p-4">
             <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-4 border border-slate-200 dark:border-white/10 shadow-xl shadow-purple-900/20">
                <Crown className="w-8 h-8 text-yellow-400" />
             </div>
             <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Unlock Pro Templates</h3>
             <p className="text-slate-600 dark:text-slate-400 text-sm mb-6">This Pro template is not available for a new purchase while subscriptions are paused.</p>

             <div className="flex w-full gap-3">
                 <Button variant="secondary" className="flex-1" onClick={() => setModalType(null)}>Cancel</Button>
                 <Button variant="gradient" className="flex-1" onClick={() => navigate('/pricing')}>View plans</Button>
             </div>
         </div>
      </Modal>
      {experienceMode && (
        <React.Suspense fallback={null}>
          <TemplateExperienceModal
            isOpen
            mode={experienceMode}
            detail={experienceDetail}
            loading={experienceLoading}
            error={experienceError}
            generationAvailable={!CREEM_REVIEW_ONLY_VIDEO_EDIT || selectedTemplateForModal?.id === GENERIC_VIDEO_TEMPLATE_ID}
            isAdmin={Boolean(user?.isAdmin)}
            initialValues={restoredQuickUseValues}
            showCreditEstimate={Boolean(user)}
            availableCredits={creemCredits ?? undefined}
            balancePending={Boolean(user) && creemCredits === null && !creemBalanceError}
            balanceError={user ? creemBalanceError : null}
            execution={executionProgress}
            onClose={closeTemplateExperience}
            onUse={switchExperienceToUse}
            onGenerate={handleQuickUseGenerate}
            onPayPerUse={creemCheckoutUiEnabled && (selectedTemplateForModal?.id === GENERIC_VIDEO_TEMPLATE_ID || experienceDetail?.singleGenerationQuote) ? handleQuickUsePayPerUse : undefined}
            onBuyCredits={creemCheckoutUiEnabled ? handleQuickUseInsufficientCredits : undefined}
            paymentBusy={paymentBusy || Boolean(returnedCheckout)}
            confirmingPayment={Boolean(returnedCheckout)}
            onMinimize={closeTemplateExperience}
            onCancel={cancelQuickUseRun}
            onReset={dismissQuickUseRun}
          />
        </React.Suspense>
      )}
      <AuthGateModal
        isOpen={modalType === 'auth'}
        onClose={() => setModalType(null)}
        destination="/"
        title="Sign up to use Dogmilk AI"
        description="Browsing and previewing templates is free. Create an account when you are ready to save or generate."
      />
    </div>
  );
};
