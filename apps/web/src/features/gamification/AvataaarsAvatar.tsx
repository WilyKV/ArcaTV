import type { CSSProperties, JSX } from 'react';

// Vendored, React-19-shimmed avataaars library (see ./avataaars/README-VENDOR.md).
// This module is the ONLY typed boundary the app imports it through.
import AvatarComponent from './avataaars/index.js';
import type { AvatarConfig } from './avatar-config.js';

export interface AvataaarsAvatarProps {
  readonly config: AvatarConfig;
  /** Rendered box size in px (the avatar is a square circle crop). */
  readonly size: number;
  readonly className?: string;
}

// Tight crop around the "Circle" avatar's coloured disc so it fills the frame
// (the library's default viewBox leaves padding for a full-body scene we don't
// use for profile avatars).
const CIRCLE_VIEWBOX = '12 40 240 240';

/**
 * Renders a character avatar from an `AvatarConfig` as a square SVG, cropped to
 * the circular headshot. Purely presentational; accessible labelling is done by
 * the wrapping component (see Avatar.tsx / AvatarBuilder.tsx).
 */
export function AvataaarsAvatar({ config, size, className = '' }: AvataaarsAvatarProps): JSX.Element {
  const style: CSSProperties = { width: size, height: size, display: 'block' };
  return (
    <AvatarComponent
      avatarStyle="Circle"
      viewBox={CIRCLE_VIEWBOX}
      width="100%"
      height="100%"
      style={style}
      className={className}
      topType={config.topType}
      accessoriesType={config.accessoriesType}
      hairColor={config.hairColor}
      facialHairType={config.facialHairType}
      facialHairColor={config.facialHairColor}
      clotheType={config.clotheType}
      clotheColor={config.clotheColor}
      graphicType={config.graphicType}
      eyeType={config.eyeType}
      eyebrowType={config.eyebrowType}
      mouthType={config.mouthType}
      skinColor={config.skinColor}
      noseType={config.noseType}
    />
  );
}
