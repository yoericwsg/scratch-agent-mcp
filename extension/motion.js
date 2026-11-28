// Tiny damped-spring integrator. Isolated world and extension pages only; no dependency/runtime code loading.
(() => {
    const running = new WeakMap();
    globalThis.scratchSpring = (element, distance = 10) => {
        if (!element) return;
        running.get(element)?.();
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { element.style.transform = ''; return; }
        let position = distance, velocity = 0, last = performance.now(), frame, stopped = false;
        const stop = () => { stopped = true; cancelAnimationFrame(frame); element.style.transform = ''; };
        running.set(element, stop);
        function tick(now) {
            if (stopped || !element.isConnected || document.hidden) { stop(); return; }
            const dt = Math.min((now - last) / 1000, 0.025); last = now;
            velocity += (-300 * position - 26 * velocity) * dt;
            position += velocity * dt;
            element.style.transform = `translateY(${position}px)`;
            if (Math.abs(position) < 0.05 && Math.abs(velocity) < 0.1) stop(); else frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
    };
})();
