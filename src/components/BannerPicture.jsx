import { useState } from 'react';
import { formatGithubUrl, optimizedMediaUrl } from '../utils/media';

// Desktop/mobile banner that prefers the small WebP copies and falls back to the originals.
export default function BannerPicture({ image, mobileImage, alt, className }) {
  const [useOriginals, setUseOriginals] = useState(false);
  const pick = (url) => (!useOriginals && optimizedMediaUrl(url)) || formatGithubUrl(url);

  return (
    <picture className={className}>
      {mobileImage && <source media="(max-width: 768px)" srcSet={pick(mobileImage)} />}
      <img
        src={pick(image || mobileImage)}
        alt={alt}
        className="hero-slide-img"
        loading="eager"
        decoding="async"
        onError={() => setUseOriginals(true)}
      />
    </picture>
  );
}
