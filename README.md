# Neuron Brain

See your vault as a living brain. Every note is a glowing neuron floating inside the dark outline of a brain, links between notes are synapses with sparks of light travelling along them, and notes that link to each other gather into bright clusters of ideas.

![Neuron Brain view](screenshot.jpg)

## Features

- **Beating heart** – your most-connected notes (home pages, big indexes) are the core functions. They live inside an anatomical heart below the brain, with chambers, aorta, veins and coronary arteries. With every beat the ventricles squeeze and a pulse travels out through the aorta and up a carotid artery to the clusters those notes feed, setting off a burst of thought there.
- **Breathing lungs** – two lungs with glowing bronchial trees breathe beside the heart. Notes with no links yet sit in the lungs and fade with every breath out, a nudge to link them. Each breath in sends oxygen through the heart and up to your recently edited (fresh) notes, which light up in the brain.
- **Nervous system** – a golden nervous system laid out like a real one: the spinal cord inside its vertebrae, nerve roots, the phrenic nerves, the sympathetic chains, and the vagus nerves running to the lungs, the heart and the solar plexus. The brain fires each heartbeat and breath down the nerves, sensations travel back up into the brain, and when a thought reaches a note linked to a core function, a signal goes down to the heart, which pumps it straight back up.
- **Circulation** – the body's arteries and veins, mapped like the real thing. Red arteries run from the aorta to the head (carotids, vertebrals, the circle of Willis and the cerebral arteries over the brain), down both arms to every fingertip through the palmar arches, round the ribs, and into the gut, kidneys, spleen and pelvis. Blue veins bring the blood back through the dural sinuses, jugulars, arm veins, the azygos system and both venae cavae, with the hepatic portal vein feeding the liver. The pulmonary arteries branch through the lungs and the pulmonary veins return to the heart. Every heartbeat sends red cells out through the arteries, and blue cells drift back to the heart.
- **Eyes** – two eyeballs under the front of the brain watch the note you have open (Obsidian tells the plugin which notes are open in your tabs; it can't see you). Switch notes and a beam of light shoots from the eyes to that note's neuron.
- **Kidneys** – the kidneys filter your notes by tag. Click a kidney to cycle through your tags; notes with that tag light up and the rest dim.
- **Spleen** – the immune system. Notes with broken links or no content get swarmed by immune cells sent from the spleen, so you can see what needs care.
- **Blood cells** – click or open a note and red blood cells rush out along all of its links, with darker cells flowing back, for as long as it stays in focus.
- **Daydreaming** – leave the brain alone for 20 seconds and it starts daydreaming: random notes from your vault light up and drift past as passing thoughts. Move the mouse or open a note and it wakes up.
- **Quick capture** – press **+ Thought** (or **N** in the brain) and type an idea. It becomes a new note, born as a gold neuron next to the note you had selected and any [[links]] you typed. Enter saves it, Ctrl+Enter saves and opens it.
- **Guides** – press **+ Guide** (or **G** in the brain) and type a topic. Neuron Brain finds the notes in your vault that match it and assembles a full guide note: an overview, step-by-step instructions, code examples, key facts and points, and a quick-reference table linking every source note. It runs entirely offline from your own notes, with no AI service and no cost. Guides are saved in a `Guides` folder (change it in settings) and appear as new neurons linked to their sources.
- **Pulsing light setting** – in Settings → Neuron Brain, turn off **Pulsing light** for a steady glow: the heart, vessels and lungs stop flashing with each beat and breath, though they still move.
- **Delete** – click any neuron and press **Delete** twice to move that note to Obsidian's trash. Its neuron disappears straight away.
- **Hands** – client sites live in the hands. Any note in a `Clients` folder, or tagged `#client`, leaves the brain and sits as a gold neuron on a fingertip or in a palm. Live sites shine, drafts pulse and test sites stay dim (set `status: live`, `draft` or `test` in the note's properties, or use those tags). Arms with their bones and the brachial plexus carry commands from the guides a site was built from down to it. Click a site to see what it was built from.
- **Glass brain** – a holographic brain shell (hemispheres, folds, cerebellum and brain stem) that glows brightest along its edges, with your notes floating inside.
- **Thought cascades** – every so often a neuron fires and the signal ripples outward through its neighbours, lighting them up as it goes.
- **Shockwave on click** – choosing a neuron sends a wave of light across the brain and a burst of sparks along its synapses.
- **Grow-in intro** – neurons burst out from the centre when the view opens, among drifting dust and distant stars.
- **Idea clusters** – notes are grouped by how they link to each other. Each cluster has a bright, star-flared core neuron (its most-linked note), and the biggest clusters are labelled.
- **Firing synapses** – your links are curved arcs shaded between the colours of the notes they join, with comet-tailed sparks running along them.
- **Trace a thought** – click a neuron to fly to it and light up everything it links to. A side panel lists those notes so you can hop between them.
- **Open notes** – use the **Open note** button in the panel, or Ctrl/Cmd-click a neuron, to open it in a new tab.
- **Search** – jump to any note by name.
- **Live vault data** – reads your notes and links straight from your vault. Press **Rewire** after adding notes or links to regrow the brain.

## Usage

Click the brain icon in the left ribbon, or run **Neuron Brain: Open brain view** from the command palette.

| Action | Result |
| --- | --- |
| Drag | Rotate the brain |
| Scroll | Zoom |
| Click a neuron | Trace its synapses |
| Ctrl/Cmd-click a neuron | Open the note |
| Esc | Release the selection and zoom back out |

Home or index notes that link to almost every note would turn the brain into one white blur, so they live in the heart instead and their links only appear when you click them.

## Installation

### From Community plugins

1. Open **Settings → Community plugins** and turn off Restricted mode.
2. Click **Browse**, search for **Neuron Brain** and install it.
3. Enable it.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/neuron-brain/`.
3. Reload the app and enable **Neuron Brain** under **Settings → Community plugins**.

## Privacy

Everything runs locally. The plugin makes no network requests and sends nothing anywhere.

## Development

```bash
npm install
npm run build   # writes main.js
```

Built with [three.js](https://threejs.org/) (MIT).

## License

MIT
