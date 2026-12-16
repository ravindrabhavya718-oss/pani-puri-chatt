import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Sparkles, SkipForward } from 'lucide-react';

interface Scene {
  id: number;
  image: string;
  alt: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  motionClass: string;
}

const SCENES: Scene[] = [
  {
    id: 0,
    image: `${import.meta.env.BASE_URL}assets/ghibli/scene-1-stall.jpg`,
    alt: 'Studio Ghibli illustration of a cheerful young woman behind a lantern-lit pani puri stall at dusk',
    eyebrow: 'Scene 1 · Warm Dusk Arrival',
    title: 'Welcome to Chatori Gali',
    subtitle:
      'Paper lanterns glow softly as the hammered brass matka chills with fresh emerald mint-coriander pani.',
    motionClass: 'ghibli-pan-left',
  },
  {
    id: 1,
    image: `${import.meta.env.BASE_URL}assets/ghibli/scene-2-prep.jpg`,
    alt: 'Studio Ghibli illustration of the stall host ladling emerald mint water into a crisp golden puri',
    eyebrow: 'Scene 2 · Handcrafted Crispness',
    title: 'Ladling the Fresh Pani',
    subtitle:
      'Each hollow golden puri is filled with spiced potato, ruby pomegranate, and a splash of tangy tamarind.',
    motionClass: 'ghibli-zoom-in',
  },
  {
    id: 2,
    image: `${import.meta.env.BASE_URL}assets/ghibli/scene-3-serve.jpg`,
    alt: 'Studio Ghibli illustration of the smiling host serving an appetizing plate of pani puri and dahi chaat',
    eyebrow: 'Scene 3 · Served With Love',
    title: 'Welcome, Pani Puri Lover!',
    subtitle:
      'There is always a warm welcome waiting at Chatori Gali. Your personal puri passport is ready.',
    motionClass: 'ghibli-pan-right',
  },
];

const SCENE_DURATION_MS = 3400;

interface GhibliIntroOverlayProps {
  visible: boolean;
  scannedCode?: string | null;
  onComplete: () => void;
}

export function GhibliIntroOverlay({
  visible,
  scannedCode,
  onComplete,
}: GhibliIntroOverlayProps) {
  const [sceneIndex, setSceneIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [failedSceneIds, setFailedSceneIds] = useState<Set<number>>(() => new Set());
  const skipButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!visible) {
      setSceneIndex(0);
      setPaused(false);
      setExiting(false);
      setFailedSceneIds(new Set());
      return;
    }
    skipButtonRef.current?.focus();
  }, [visible]);

  useEffect(() => {
    if (!visible || paused || exiting) return;

    const timer = window.setTimeout(() => {
      if (sceneIndex < SCENES.length - 1) {
        setSceneIndex((prev) => prev + 1);
      } else {
        setExiting(true);
        window.setTimeout(onComplete, 550);
      }
    }, SCENE_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [visible, paused, exiting, sceneIndex, onComplete]);

  if (!visible) return null;

  const currentScene = SCENES[sceneIndex];
  const handleRevealNow = () => {
    setExiting(true);
    window.setTimeout(onComplete, 350);
  };

  return (
    <section
      className={`ghibli-overlay ${exiting ? 'is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Three-scene Chatori Gali welcome animation"
      aria-live="polite"
    >
      <div className="ghibli-backdrop-glow" aria-hidden="true" />

      <div className="ghibli-stage">
        <div className="ghibli-frame-wrap">
          {SCENES.map((scene, idx) => (
            <img
              key={scene.id}
              src={scene.image}
              alt={scene.alt}
              width={1200}
              height={900}
              fetchPriority={idx === 0 ? 'high' : 'auto'}
              aria-hidden={idx !== sceneIndex}
              onError={() =>
                setFailedSceneIds((failed) => new Set(failed).add(scene.id))
              }
              className={[
                'ghibli-scene-img',
                scene.motionClass,
                idx === sceneIndex ? 'is-active' : '',
                paused ? 'is-paused' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          ))}

          {failedSceneIds.has(currentScene.id) && (
            <div
              className={[
                'ghibli-scene-fallback',
                currentScene.motionClass,
                paused ? 'is-paused' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              role="status"
            >
              <Sparkles size={36} aria-hidden="true" />
              <p>One illustration could not load; the welcome story will continue.</p>
            </div>
          )}

          <div className="ghibli-particles" aria-hidden="true">
            <span className="firefly f1" />
            <span className="firefly f2" />
            <span className="firefly f3" />
            <span className="firefly f4" />
            <span className="firefly f5" />
            <span className="steam-wisp s1" />
            <span className="steam-wisp s2" />
          </div>

          <div className="ghibli-vignette" aria-hidden="true" />

          <div className="ghibli-top-bar">
            <span className="ghibli-badge">
              <Sparkles size={14} aria-hidden="true" />
              {scannedCode ? `Purchase Confirmed: ${scannedCode}` : 'Chatori Gali Story'}
            </span>

            <div className="ghibli-controls">
              <button
                type="button"
                className="ghibli-ctrl-btn"
                aria-label={paused ? 'Resume welcome animation' : 'Pause welcome animation'}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? (
                  <>
                    <Play size={15} aria-hidden="true" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause size={15} aria-hidden="true" />
                    Pause
                  </>
                )}
              </button>
              <button
                type="button"
                className="ghibli-ctrl-btn is-primary"
                ref={skipButtonRef}
                disabled={exiting}
                onClick={handleRevealNow}
              >
                Skip Intro
                <SkipForward size={15} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="ghibli-caption-box" key={currentScene.id}>
            <p className="ghibli-eyebrow">{currentScene.eyebrow}</p>
            <h2 id="ghibli-scene-title" className="ghibli-title">
              {currentScene.title}
            </h2>
            <p className="ghibli-subtitle">{currentScene.subtitle}</p>

            <div className="ghibli-progress-row" role="group" aria-label="Welcome story progress">
              {SCENES.map((scene, idx) => (
                <span
                  key={scene.id}
                  aria-current={idx === sceneIndex ? 'step' : undefined}
                  aria-label={scene.eyebrow}
                  className={`ghibli-step-pill ${idx === sceneIndex ? 'is-current' : ''} ${idx < sceneIndex ? 'is-done' : ''}`}
                >
                  <span
                    className={`ghibli-step-fill ${paused ? 'is-paused' : ''}`}
                    style={{ animationDuration: `${SCENE_DURATION_MS}ms` }}
                  />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
