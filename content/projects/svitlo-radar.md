+++
title = "Svitlo Radar"
description = "Svitlo Radar показує графіки відключень електроенергії в Чернівецькій області на сьогодні й завтра для вибраної черги."
weight = 1
summary = "Графіки відключень світла для Чернівецької області."
stack = "Web · Cloudflare Pages"
+++

Вебсторінка показує графік відключень для вибраної черги на сьогодні й завтра.

Сайт отримує графіки з API на Cloudflare Workers. Worker регулярно оновлює дані й віддає їх із кешу.

[Відкрити Svitlo Radar](https://svitlo-radar.pages.dev/) · [Код Worker](https://github.com/mercurieus/svitlo-radar-worker)
