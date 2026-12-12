import { useState } from 'react';
import { formatGithubUrl, optimizedMediaUrl } from '../utils/media';

// <img> that loads the small WebP copy of an uploaded photo, falling back to the
// original when no copy exists yet (e.g. uploaded since the last deploy).
export default function SmartImg({ src, onError, ...rest }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const optimized = optimizedMediaUrl(src);
  const useOptimized = Boolean(optimized) && failedSrc !== src;

  return (
    <img
      {...rest}
      src={useOptimized ? optimized : formatGithubUrl(src)}
      onError={(e) => {
        if (useOptimized) setFailedSrc(src);
        else if (onError) onError(e);
      }}
    />
  );
}
