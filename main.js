const SHIP_CONFIG = {
    scout: { name: 'Scout', emoji: '🚀', cost: 0, baseStats: { maxHealth: 100, speed: 0.2, damage: 10, magnet: 100 } },
    ufo: { name: 'Interstellar UFO', emoji: '🛸', cost: 50, baseStats: { maxHealth: 80, speed: 0.3, damage: 8, magnet: 150 } },
    destroyer: { name: 'Galactic Destroyer', emoji: '🛰️', cost: 100, baseStats: { maxHealth: 200, speed: 0.1, damage: 25, magnet: 80 } }
};

class Engine {
    constructor() {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.resize();
        window.addEventListener('resize', () => this.resize());

        // Game State
        this.isRunning = false;
        this.isPaused = false;
        this.time = 0;
        this.shards = 0;
        this.level = 1;
        this.xp = 0;
        this.xpToNextLevel = 100;
        this.isRevivable = true;

        // Entities
        this.player = null;
        this.enemies = [];
        this.projectiles = [];
        this.pickups = [];
        this.particles = [];

        // Inputs
        this.keys = {};
        window.addEventListener('keydown', (e) => this.keys[e.key] = true);
        window.addEventListener('keyup', (e) => this.keys[e.key] = false);

        this.lastTime = 0;
        this.spawnTimer = 0;
        this.spawnRate = 2000;

        this.joystick = new Joystick();
        this.loadMeta();
    }

    resize() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    loadMeta() {
        const saved = localStorage.getItem('lost_in_space_save');
        this.meta = saved ? JSON.parse(saved) : {
            totalShards: 0,
            currentShipId: 'scout',
            unlockedShips: ['scout'],
            shipUpgrades: {
                scout: { maxHealth: 0, speed: 0, damage: 0, magnet: 0 },
                ufo: { maxHealth: 0, speed: 0, damage: 0, magnet: 0 },
                destroyer: { maxHealth: 0, speed: 0, damage: 0, magnet: 0 }
            }
        };
    }

    saveMeta() {
        localStorage.setItem('lost_in_space_save', JSON.stringify(this.meta));
    }

    init() {
        const shipInfo = SHIP_CONFIG[this.meta.currentShipId];
        const upgrades = this.meta.shipUpgrades[this.meta.currentShipId];

        this.player = new Player(this.canvas.width / 2, this.canvas.height / 2, shipInfo, upgrades);
        this.enemies = [];
        this.projectiles = [];
        this.pickups = [];
        this.particles = [];
        this.time = 0;
        this.level = 1;
        this.xp = 0;
        this.xpToNextLevel = 100;
        this.shards = 0;
        this.isRunning = true;
        this.isPaused = false;
        this.isRevivable = true;
        this.spawnRate = 2000;
        this.joystick.show();
    }


    startLoop() {
        requestAnimationFrame(this.loop.bind(this));
    }

    loop(timestamp) {
        const dt = timestamp - this.lastTime;
        this.lastTime = timestamp;

        if (this.isRunning && !this.isPaused) {
            this.update(dt);
        }
        this.draw();

        requestAnimationFrame(this.loop.bind(this));
    }

    update(dt) {
        this.time += dt;
        this.spawnTimer += dt;

        if (this.spawnTimer > this.spawnRate) {
            this.spawnEnemy();
            this.spawnTimer = 0;
            this.spawnRate = Math.max(500, 2000 - (this.time / 1000) * 10);
        }

        this.player.update(this.keys, this.joystick, this.canvas.width, this.canvas.height, dt);

        // Auto-fire
        this.player.weaponTimer += dt;
        if (this.player.weaponTimer > this.player.fireRate) {
            this.fireProjectile();
            this.player.weaponTimer = 0;
        }

        // Update Projectiles
        this.projectiles.forEach((p, i) => {
            p.update(dt);
            if (p.x < -100 || p.x > this.canvas.width + 100 || p.y < -100 || p.y > this.canvas.height + 100) {
                this.projectiles.splice(i, 1);
            }
        });

        // Update Enemies
        this.enemies.forEach((e, i) => {
            e.update(this.player, dt);

            const dist = Math.hypot(this.player.x - e.x, this.player.y - e.y);
            if (dist < this.player.size + e.size) {
                this.player.health -= e.damage * (dt / 1000);
                if (this.player.health <= 0) this.gameOver();
            }

            this.projectiles.forEach((p, pi) => {
                const pDist = Math.hypot(p.x - e.x, p.y - e.y);
                if (pDist < e.size + p.size) {
                    e.health -= this.player.damage;
                    this.projectiles.splice(pi, 1);
                    if (e.health <= 0) this.killEnemy(e, i);
                }
            });
        });

        // Update Pickups
        this.pickups.forEach((pu, i) => {
            const dist = Math.hypot(this.player.x - pu.x, this.player.y - pu.y);
            if (dist < this.player.magnetRange) {
                const angle = Math.atan2(this.player.y - pu.y, this.player.x - pu.x);
                pu.x += Math.cos(angle) * 0.5 * dt;
                pu.y += Math.sin(angle) * 0.5 * dt;
            }
            if (dist < this.player.size + 15) {
                this.collectPickup(pu);
                this.pickups.splice(i, 1);
            }
        });

        // Update particles
        this.particles.forEach((part, i) => {
            part.update();
            if (part.alpha <= 0) this.particles.splice(i, 1);
        });

        this.updateHUD();
    }

    spawnEnemy() {
        const side = Math.floor(Math.random() * 4);
        let x, y;
        if (side === 0) { x = Math.random() * this.canvas.width; y = -50; }
        else if (side === 1) { x = this.canvas.width + 50; y = Math.random() * this.canvas.height; }
        else if (side === 2) { x = Math.random() * this.canvas.width; y = this.canvas.height + 50; }
        else { x = -50; y = Math.random() * this.canvas.height; }

        this.enemies.push(new Enemy(x, y, this.level));
    }

    fireProjectile() {
        let target = null;
        let minDist = Infinity;
        this.enemies.forEach(e => {
            const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
            if (d < minDist) { minDist = d; target = e; }
        });

        const angle = target ? Math.atan2(target.y - this.player.y, target.x - this.player.x) : Math.random() * Math.PI * 2;
        this.projectiles.push(new Projectile(this.player.x, this.player.y, angle));
    }

    killEnemy(e, index) {
        this.enemies.splice(index, 1);
        this.pickups.push(new Pickup(e.x, e.y, Math.random() > 0.85 ? 'shard' : 'xp'));
        for (let i = 0; i < 8; i++) {
            this.particles.push(new Particle(e.x, e.y, '#bc13fe'));
        }
    }

    collectPickup(pu) {
        if (pu.type === 'xp') {
            this.xp += 15;
            if (this.xp >= this.xpToNextLevel) this.levelUp();
        } else {
            this.shards += 1;
        }
    }

    levelUp() {
        this.level++;
        this.xp = 0;
        this.xpToNextLevel = Math.floor(this.xpToNextLevel * 1.25);
        this.isPaused = true;
        showUpgradeScreen();
    }

    gameOver() {
        this.isRunning = false;
        this.meta.totalShards += this.shards;
        this.saveMeta();
        this.joystick.hide();
        showGameOverScreen(this.level, this.shards, this.isRevivable);
    }


    revive() {
        this.player.health = this.player.maxHealth;
        this.isRevivable = false;
        this.isRunning = true;
        this.enemies = [];
        document.getElementById('gameover-screen').classList.remove('active');
        document.getElementById('hud').style.display = 'flex';
    }

    updateHUD() {
        document.getElementById('xp-bar').style.width = `${(this.xp / this.xpToNextLevel) * 100}%`;
        document.getElementById('level-display').innerText = this.level;
        document.getElementById('shard-display').innerText = this.shards;

        const mins = Math.floor(this.time / 60000);
        const secs = Math.floor((this.time % 60000) / 1000);
        document.getElementById('timer-display').innerText = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    draw() {
        this.ctx.fillStyle = '#020205';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // Starfield effect
        this.ctx.fillStyle = 'white';
        for (let i = 0; i < 50; i++) {
            const x = (Math.sin(i * 1234) * 0.5 + 0.5) * this.canvas.width;
            const y = (Math.cos(i * 5678) * 0.5 + 0.5) * this.canvas.height;
            this.ctx.globalAlpha = 0.2 + Math.random() * 0.5;
            this.ctx.fillRect(x, y, 1, 1);
        }
        this.ctx.globalAlpha = 1;

        if (this.player) this.player.draw(this.ctx);
        this.enemies.forEach(e => e.draw(this.ctx));
        this.projectiles.forEach(p => p.draw(this.ctx));
        this.pickups.forEach(pu => pu.draw(this.ctx));
        this.particles.forEach(p => p.draw(this.ctx));
    }
}

class Player {
    constructor(x, y, config, upgrades) {
        this.x = x;
        this.y = y;
        this.emoji = config.emoji;
        this.size = 25;
        this.baseSpeed = config.baseStats.speed;
        this.speed = this.baseSpeed + (upgrades.speed * 0.05);
        this.health = config.baseStats.maxHealth + (upgrades.maxHealth * 50);
        this.maxHealth = this.health;
        this.damage = config.baseStats.damage + (upgrades.damage * 10);
        this.magnetRange = config.baseStats.magnet + (upgrades.magnet * 40);
        this.fireRate = 750;
        this.weaponTimer = 0;
    }

    update(keys, joystick, w, h, dt) {
        let dx = 0, dy = 0;

        if (joystick && joystick.active) {
            dx = joystick.vector.x;
            dy = joystick.vector.y;
            // Apply deadzone
            if (Math.abs(dx) < 0.1) dx = 0;
            if (Math.abs(dy) < 0.1) dy = 0;
        } else {
            if (keys['ArrowUp'] || keys['w']) dy -= 1;
            if (keys['ArrowDown'] || keys['s']) dy += 1;
            if (keys['ArrowLeft'] || keys['a']) dx -= 1;
            if (keys['ArrowRight'] || keys['d']) dx += 1;

            if (dx !== 0 && dy !== 0) {
                dx *= Math.SQRT1_2;
                dy *= Math.SQRT1_2;
            }
        }

        this.x += dx * this.speed * dt;
        this.y += dy * this.speed * dt;

        this.x = Math.max(this.size, Math.min(w - this.size, this.x));
        this.y = Math.max(this.size, Math.min(h - this.size, this.y));
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);

        // Rocket (🚀) and Satellite (🛰️) usually point 45deg right.
        // Rotate -45deg (-Math.PI / 4) to make them point straight up.
        // UFO (🛸) is usually horizontal, so we keep it at 0.
        let rotation = 0;
        if (this.emoji === '🚀' || this.emoji === '🛰️') {
            rotation = -Math.PI / 4;
        }
        ctx.rotate(rotation);

        ctx.font = `${this.size * 2}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Ghost effect for motion
        ctx.globalAlpha = 0.3;
        ctx.fillText(this.emoji, -5, -5);
        ctx.globalAlpha = 1.0;
        ctx.fillText(this.emoji, 0, 0);

        ctx.restore();

        // Health bar (drawn separately to avoid rotation)
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.fillStyle = 'rgba(255, 0, 0, 0.4)';
        ctx.fillRect(-20, 30, 40, 4);
        ctx.fillStyle = '#00f3ff';
        ctx.fillRect(-20, 30, 40 * (this.health / this.maxHealth), 4);
        ctx.restore();
    }
}

class Enemy {
    constructor(x, y, level) {
        this.x = x;
        this.y = y;
        this.size = 20;
        this.speed = 0.04 + Math.random() * 0.04;
        this.health = 25 + level * 8;
        this.damage = 15;
        this.color = '#bc13fe';
    }

    update(player, dt) {
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        this.x += Math.cos(angle) * this.speed * dt;
        this.y += Math.sin(angle) * this.speed * dt;
    }

    draw(ctx) {
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        // Star shape for cosmic entities
        for (let i = 0; i < 5; i++) {
            ctx.lineTo(this.x + this.size * Math.cos(i * 2 * Math.PI / 5), this.y + this.size * Math.sin(i * 2 * Math.PI / 5));
            ctx.lineTo(this.x + (this.size / 2) * Math.cos((i + 0.5) * 2 * Math.PI / 5), this.y + (this.size / 2) * Math.sin((i + 0.5) * 2 * Math.PI / 5));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }
}

class Projectile {
    constructor(x, y, angle) {
        this.x = x;
        this.y = y;
        this.angle = angle;
        this.speed = 0.6;
        this.size = 5;
    }
    update(dt) {
        this.x += Math.cos(this.angle) * this.speed * dt;
        this.y += Math.sin(this.angle) * this.speed * dt;
    }
    draw(ctx) {
        ctx.fillStyle = '#00f3ff';
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#00f3ff';
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
    }
}

class Pickup {
    constructor(x, y, type) {
        this.x = x;
        this.y = y;
        this.type = type; // 'xp' (blue ring) or 'shard' (gold block)
    }
    draw(ctx) {
        ctx.save();
        if (this.type === 'xp') {
            ctx.strokeStyle = '#00f3ff';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(this.x, this.y, 6, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = 'rgba(0, 243, 255, 0.5)';
            ctx.fill();
        } else {
            ctx.fillStyle = '#ffd700';
            ctx.shadowBlur = 8;
            ctx.shadowColor = '#ffd700';
            ctx.fillRect(this.x - 4, this.y - 4, 8, 8);
        }
        ctx.restore();
    }
}

class Particle {
    constructor(x, y, color) {
        this.x = x; this.y = y;
        this.vx = (Math.random() - 0.5) * 6;
        this.vy = (Math.random() - 0.5) * 6;
        this.alpha = 1; this.color = color;
    }
    update() { this.x += this.vx; this.y += this.vy; this.alpha -= 0.03; }
    draw(ctx) {
        ctx.save(); ctx.globalAlpha = this.alpha; ctx.fillStyle = this.color;
        ctx.beginPath(); ctx.arc(this.x, this.y, 2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}

class Joystick {
    constructor() {
        this.zone = document.getElementById('joystick-zone');
        this.knob = document.getElementById('joystick-knob');
        this.active = false;
        this.center = { x: 0, y: 0 };
        this.radius = 75; // Half of 150px
        this.vector = { x: 0, y: 0 };

        this.init();
    }

    init() {
        if (this.zone) {
            this.setupEvents();
            // Detect touch support
            if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
                this.isTouchDevice = true;
            }
        }
    }

    show() {
        if (this.isTouchDevice && this.zone) {
            this.zone.classList.add('visible');
            this.updateCenter();
        }
    }

    hide() {
        if (this.zone) {
            this.zone.classList.remove('visible');
        }
    }

    setupEvents() {
        // Touch events
        this.zone.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.active = true;
            this.updateCenter();
            this.handleTouch(e.changedTouches[0]);
        }, { passive: false });

        this.zone.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (this.active) {
                this.handleTouch(e.changedTouches[0]);
            }
        }, { passive: false });

        this.zone.addEventListener('touchend', (e) => {
            e.preventDefault();
            this.active = false;
            this.reset();
        }, { passive: false });

        // Update center on scroll/resize
        window.addEventListener('resize', () => {
            this.updateCenter();
            if (this.active) this.reset();
        });
        window.addEventListener('scroll', () => this.updateCenter());
    }

    updateCenter() {
        if (!this.zone) return;
        const rect = this.zone.getBoundingClientRect();
        this.center = {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
        };
    }

    handleTouch(touch) {
        const dx = touch.clientX - this.center.x;
        const dy = touch.clientY - this.center.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // Clamp visually to radius
        const clampedDist = Math.min(dist, this.radius);
        const angle = Math.atan2(dy, dx);

        const knobX = Math.cos(angle) * clampedDist;
        const knobY = Math.sin(angle) * clampedDist;

        this.knob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;

        // Normalize vector for output (0 to 1 magnitude)
        this.vector.x = dx / this.radius;
        this.vector.y = dy / this.radius;

        // Clamp vector magnitude to 1
        const vecMag = Math.sqrt(this.vector.x ** 2 + this.vector.y ** 2);
        if (vecMag > 1) {
            this.vector.x /= vecMag;
            this.vector.y /= vecMag;
        }
    }

    reset() {
        this.active = false;
        this.knob.style.transform = 'translate(-50%, -50%)';
        this.vector = { x: 0, y: 0 };
    }
}


// UI HANDLERS
const game = new Engine();

function showUpgradeScreen() {
    document.getElementById('upgrade-screen').classList.add('active');
    const container = document.getElementById('upgrade-options');
    container.innerHTML = '';

    const options = [
        { name: 'Engine Overclock', effect: () => game.player.speed *= 1.15, desc: '+15% Speed' },
        { name: 'Gravity Core', effect: () => game.player.magnetRange += 50, desc: '+50 Magnet Range' },
        { name: 'Phase Cannon', effect: () => game.player.damage += 10, desc: '+10 Damage' },
        { name: 'Rapid Fire', effect: () => game.player.fireRate *= 0.8, desc: '20% Reduced Reload Time' }
    ];

    options.sort(() => 0.5 - Math.random()).slice(0, 3).forEach(opt => {
        const div = document.createElement('div');
        div.className = 'glass-panel neon-border pulse';
        div.style.padding = '25px';
        div.style.cursor = 'pointer';
        div.style.width = '220px';
        div.style.textAlign = 'center';
        div.innerHTML = `<h3>${opt.name}</h3><p style="margin-top:10px; font-size: 0.8rem; color: var(--text-secondary);">${opt.desc}</p>`;
        div.onclick = () => {
            opt.effect();
            document.getElementById('upgrade-screen').classList.remove('active');
            game.isPaused = false;
        };
        container.appendChild(div);
    });
}

function showGameOverScreen(lvl, sh, rev) {
    document.getElementById('hud').style.display = 'none';
    document.getElementById('gameover-screen').classList.add('active');
    document.getElementById('final-level').innerText = lvl;
    document.getElementById('final-shards').innerText = sh;
    document.getElementById('revive-btn').style.display = rev ? 'block' : 'none';
}

document.getElementById('start-btn').onclick = () => {
    document.getElementById('menu-screen').classList.remove('active');
    document.getElementById('hud').style.display = 'flex';
    game.init();
};

document.getElementById('revive-btn').onclick = () => {
    const btn = document.getElementById('revive-btn');
    btn.innerText = 'CONNECTING TO SATELLITE...';
    btn.disabled = true;
    setTimeout(() => {
        game.revive();
        btn.innerText = 'Watch Ad to Revive';
        btn.disabled = false;
    }, 1500);
};

document.getElementById('retry-btn').onclick = () => {
    document.getElementById('gameover-screen').classList.remove('active');
    document.getElementById('menu-screen').classList.add('active');
};

document.getElementById('shop-btn').onclick = () => {
    document.getElementById('menu-screen').classList.remove('active');
    document.getElementById('shop-screen').classList.add('active');
    renderShop();
};

document.getElementById('close-shop-btn').onclick = () => {
    document.getElementById('shop-screen').classList.remove('active');
    document.getElementById('menu-screen').classList.add('active');
};

// Ad Banner Interaction
document.querySelectorAll('.ad-banner').forEach(banner => {
    banner.onclick = () => {
        const adText = banner.querySelector('p')?.innerText || "COSMIC CLICKER";
        alert(`Redirecting to: ${adText}\n(This is a mock advertisement interaction)`);
    };
});


function renderShop() {
    document.getElementById('shop-shard-display').innerText = game.meta.totalShards;
    const shipList = document.getElementById('ship-list');
    shipList.innerHTML = '';

    Object.keys(SHIP_CONFIG).forEach(id => {
        const entry = SHIP_CONFIG[id];
        const isUnlocked = game.meta.unlockedShips.includes(id);
        const isSelected = game.meta.currentShipId === id;

        const div = document.createElement('div');
        div.className = `ship-item glass-panel neon-border ${isSelected ? 'selected' : ''} ${!isUnlocked ? 'locked' : ''}`;
        div.innerHTML = `
            <div style="font-size: 2rem; margin-bottom: 5px;">${entry.emoji}</div>
            <div style="font-weight: bold;">${entry.name}</div>
            <div style="font-size: 0.7rem; color: #aaa;">${!isUnlocked ? `Unlock: ${entry.cost} Shards` : 'UNLOCKED'}</div>
        `;
        div.onclick = () => {
            if (isUnlocked) {
                game.meta.currentShipId = id;
                game.saveMeta();
                renderShop();
            } else if (game.meta.totalShards >= entry.cost) {
                game.meta.totalShards -= entry.cost;
                game.meta.unlockedShips.push(id);
                game.meta.currentShipId = id;
                game.saveMeta();
                renderShop();
            }
        };
        shipList.appendChild(div);
    });

    const currentShipId = game.meta.currentShipId;
    const upgradeList = document.getElementById('upgrade-list');
    upgradeList.innerHTML = '';

    const upgradeTypes = [
        { id: 'maxHealth', name: 'Reinforced Hull', cost: 15, desc: '+50 Starting HP' },
        { id: 'speed', name: 'Ion Burst', cost: 20, desc: '+5% Move Speed' },
        { id: 'damage', name: 'Phase Cannon', cost: 25, desc: '+10 Starting DMG' },
        { id: 'magnet', name: 'Gravity Core', cost: 15, desc: '+40 Attraction' }
    ];

    upgradeTypes.forEach(u => {
        const level = game.meta.shipUpgrades[currentShipId][u.id];
        const cost = Math.floor(u.cost * Math.pow(1.5, level));
        const div = document.createElement('div');
        div.className = 'glass-panel neon-border';
        div.style.padding = '15px';
        div.innerHTML = `
            <h4 style="color: var(--neon-cyan)">${u.name} (Lv ${level})</h4>
            <p style="font-size: 0.7rem; color: #999; margin: 5px 0;">${u.desc}</p>
            <button class="btn btn-primary" style="padding: 5px 10px; font-size: 0.7rem;" 
                ${game.meta.totalShards < cost ? 'disabled' : ''}>
                UPGRADE: ${cost}
            </button>
        `;
        div.querySelector('button').onclick = () => {
            game.meta.totalShards -= cost;
            game.meta.shipUpgrades[currentShipId][u.id]++;
            game.saveMeta();
            renderShop();
        };
        upgradeList.appendChild(div);
    });
}

game.startLoop();
