import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

/** 60fps.design 推荐的高质感物理弹簧配置：干脆不黏腻、回弹极克制 */
export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.78,
};

export const SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 36,
  mass: 0.85,
};

export const EASE_EDITORIAL: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * 滚动计数动画（参考 React Bits CountUp，采用等宽数字 tabular-nums 防抖动）
 */
interface AnimatedNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  formatLocale?: boolean;
  className?: string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  prefix = '',
  suffix = '',
  formatLocale = false,
  className = '',
}) => {
  const reduceMotion = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = value;
    if (reduceMotion || startVal === value) {
      setDisplay(value);
      return;
    }
    const duration = 420;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      // easeOutExpo 柔和收敛
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const next = Math.round(startVal + (value - startVal) * eased);
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduceMotion]);

  const formatted = formatLocale ? display.toLocaleString('zh-CN') : String(display);
  return (
    <span className={`tabular-num ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

/**
 * 指针追随柔和暖金光斑卡片（参考 React Bits / Aceternity Spotlight Card）
 * 仅在桌面精细指针设备上更新 CSS 变量，手机触屏零性能损耗
 */
interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  onMouseMove,
  ...rest
}) => {
  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
    onMouseMove?.(e);
  };

  return (
    <div className={`spotlight-card ${className}`} onMouseMove={handleMove} {...rest}>
      {children}
    </div>
  );
};

/**
 * 跨平台统一弹窗 / 移动端原生 Bottom Sheet 抽屉
 * - 桌面端：弹性微缩放居中弹窗
 * - 手机端（<=780px）：原生 iOS 风格底部弹簧滑出抽屉 + 顶部拉手横条 + 锁底防穿透滚动
 */
interface MotionModalProps {
  onClose: () => void;
  size?: 'sm' | 'md' | 'xl';
  className?: string;
  children: React.ReactNode;
}

export const MotionModal: React.FC<MotionModalProps> = ({
  onClose,
  size = 'md',
  className = '',
  children,
}) => {
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 780;

  return (
    <motion.div
      className="modal-backdrop"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <motion.div
        className={`modal-sheet modal-sheet-${size} ${className}`}
        initial={
          reduceMotion
            ? false
            : isMobile
              ? { y: '100%', opacity: 0.9 }
              : { y: 18, scale: 0.97, opacity: 0 }
        }
        animate={isMobile ? { y: 0, opacity: 1 } : { y: 0, scale: 1, opacity: 1 }}
        exit={
          reduceMotion
            ? undefined
            : isMobile
              ? { y: '100%', opacity: 0.85 }
              : { y: 14, scale: 0.97, opacity: 0 }
        }
        transition={SPRING_SHEET}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grab-bar" aria-hidden="true">
          <span />
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
};
