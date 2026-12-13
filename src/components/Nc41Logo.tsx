import nc41IconSrc from '@/assets/images/nc41_lab_icon_1797143514098.jpg';

interface Nc41LogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<Nc41LogoProps['size']>, string> = {
  xs: 'h-6 w-6 rounded-md',
  sm: 'h-7 w-7 rounded-lg',
  md: 'h-10 w-10 rounded-xl',
  lg: 'h-14 w-14 rounded-2xl',
};

export function Nc41Logo({ size = 'sm', className = '' }: Nc41LogoProps) {
  return (
    <img
      src={nc41IconSrc}
      alt="NC41 Lab"
      referrerPolicy="no-referrer"
      className={`shrink-0 border border-[#262626] bg-black object-cover ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
