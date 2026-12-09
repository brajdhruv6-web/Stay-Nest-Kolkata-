
'use client';

import { useState, useEffect } from 'react';
import type { Timestamp } from 'firebase/firestore';

const SubscriptionCountdown = ({ expiryTimestamp }: { expiryTimestamp: Timestamp }) => {
    const [timeLeft, setTimeLeft] = useState<string | null>(null);
    const [isClient, setIsClient] = useState(false);

    useEffect(() => {
        setIsClient(true);
    }, []);

    useEffect(() => {
        if (!expiryTimestamp || !isClient) return;

        const expiryDate = expiryTimestamp.toDate();

        const calculateTimeLeft = () => {
            const difference = +expiryDate - +new Date();
            if (difference <= 0) {
                setTimeLeft('Expired');
                if (timer) clearInterval(timer);
                return;
            }

            const days = Math.floor(difference / (1000 * 60 * 60 * 24));
            const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
            const minutes = Math.floor((difference / 1000 / 60) % 60);
            const seconds = Math.floor((difference / 1000) % 60);

            setTimeLeft(`${days}d ${hours}h ${minutes}m ${seconds}s`);
        };
        
        const timer = setInterval(calculateTimeLeft, 1000);
        calculateTimeLeft(); // Initial call

        return () => clearInterval(timer);
    }, [expiryTimestamp, isClient]);

    if (!isClient || timeLeft === null) {
        return <span className="text-muted-foreground">Calculating...</span>;
    }

    return (
        <span className={timeLeft === 'Expired' ? 'text-destructive font-medium' : 'font-mono'}>
            {timeLeft}
        </span>
    );
};

export default SubscriptionCountdown;
