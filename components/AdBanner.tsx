
import React, { useEffect, useRef } from 'react';

const AdBanner: React.FC = () => {
  const CLIENT_ID = 'ca-app-pub-7214158120793804';
  const SLOT_ID = '9361321018';
  const adRef = useRef<HTMLModElement>(null);
  const pushedRef = useRef(false);

  useEffect(() => {
    let intervalId: any;
    let attempts = 0;
    const MAX_ATTEMPTS = 20; // Retry for ~10 seconds

    const retryLoad = () => {
        if (!adRef.current) return;

        // 1. Check Layout Readiness
        const width = adRef.current.offsetWidth;
        if (width === 0) {
            attempts++;
            if (attempts >= MAX_ATTEMPTS) {
                 clearInterval(intervalId);
            }
            return;
        }

        // 2. Attempt Push
        if (!pushedRef.current) {
            try {
                if (adRef.current.querySelector('iframe')) {
                    pushedRef.current = true;
                    clearInterval(intervalId);
                    return;
                }

                (window as any).adsbygoogle = (window as any).adsbygoogle || [];
                (window as any).adsbygoogle.push({});
                pushedRef.current = true;
                clearInterval(intervalId);
            } catch (e) {
                // Retry on next tick
                attempts++;
                if (attempts >= MAX_ATTEMPTS) {
                    clearInterval(intervalId);
                }
            }
        }
    };

    intervalId = setInterval(retryLoad, 500);
    return () => clearInterval(intervalId);
  }, []);

  return (
    <div className="w-full flex justify-center items-center z-50 pointer-events-auto bg-transparent" style={{ height: '90px', minHeight: '90px', maxHeight: '90px' }}>
        <ins className="adsbygoogle"
             ref={adRef}
             style={{ 
                 display: 'block', 
                 width: '100%', 
                 height: '90px',
                 background: 'transparent',
                 backgroundColor: 'transparent',
                 boxShadow: 'none'
             }}
             data-ad-client={CLIENT_ID}
             data-ad-slot={SLOT_ID}
             data-ad-format="horizontal" 
             data-full-width-responsive="true">
        </ins>
    </div>
  );
};

export default AdBanner;
