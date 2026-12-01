# Mobile Deck

Mobile-first dashboard cards for Home Assistant, in the spirit of Bubble Card.

- **Dock**: a floating bottom menu that replaces Home Assistant's top bar and sidebar.
- **Button**: pill button with swipe-to-adjust (lights, covers, fans, media volume, numbers).
- **Thermostat**: full-width single-row card (12×1) with current temperature, humidity, set point, +/- buttons, mode (heat / cool / auto) and power.
- **Popup**: bottom sheet that opens from a `#hash` and holds any cards.
- **Separator**: section heading.

Every card has its own visual editor. No YAML is required.

## Install

**HACS (custom repository)**
1. HACS → ⋮ → *Custom repositories* → add this repo, category **Dashboard**.
2. Install **Mobile Deck**, then hard-refresh the browser or restart the Companion app.

**Manual**
1. Copy `dist/mobile-deck.js` to `/config/www/mobile-deck.js`.
2. Settings → Dashboards → ⋮ → Resources → add `/local/mobile-deck.js` as a **JavaScript module**.

## Set up the dock

1. Edit a dashboard → **Add card** → **Mobile Deck: Dock**. The new card is pre-filled with your dashboard's views.
2. In the editor, reorder items, change icons, pick any tap action, or use **Fill from my dashboard views** / **Fill from the sidebar**.
3. Leave edit mode. The top bar and sidebar disappear and the dock floats at the bottom.

The **Menu** button on the dock opens a sheet with every sidebar panel, profile, entity search, Assist, *Edit dashboard*, reload, and a switch that brings the normal Home Assistant menus back.

### How the dock behaves

| Situation | Behaviour |
| --- | --- |
| Dashboard edit mode | Header returns, dock hides, so you can never lock yourself out of editing. |
| `/config`, `/developer-tools`, `/profile` | Normal HA menus come back and the dock hides (configurable with *Panels that keep the normal Home Assistant menus*). |
| Moving between views | Dock stays in place. Add the card to each view for a seamless handover. |
| Text field focused on a phone | Dock slides away so it does not ride over the keyboard. |
| Editor preview | Shows an inline mock of the dock instead of the real one. |

**Escape hatch:** add `?mdeck=off` to the dashboard URL to disable the dock and all menu hiding.

### Choosing what appears in the Menu button

In the dock editor, open **Menu button contents** to choose shortcuts, the profile chip and the menu switch. Below it, **Panels in the Menu button** lets you pick panels and put them in your own order with the up/down arrows (use *Add a panel…* to add more, *Reset to all* to go back to the sidebar order). Panels you pick appear even if you hid them in the normal sidebar. If you hide both the switch and the Settings panel, you can still get the normal menus back with `?mdeck=off`.

### Dock options

| Option | Default | Notes |
| --- | --- | --- |
| `items` | `[]` | Up to 5. Each has `name`, `icon`, `tap_action`, optional `entity` (shows a dot while it is on). |
| `labels` | `active` | `active`, `always`, or `never`. |
| `hide_header` | `true` | Hides the dashboard top bar. |
| `hide_sidebar` | `true` | Hides the sidebar and drawer. |
| `show_more` / `more_icon` / `more_label` | `true` / `mdi:dots-grid` / `Menu` | The Menu button. |
| `native_panels` | `[config, developer-tools, profile]` | Panels that keep the normal menus. |
| `menu_panels` | all | Panel URLs to show in the Menu sheet, in exactly this order (e.g. `[lovelace, map, energy]`). Omit it to show every sidebar panel in sidebar order. |
| `menu_show_panels` | `true` | `false` hides the panel grid entirely. |
| `menu_shortcuts` | `[search, assist, edit, reload]` | Pick any subset; `[]` hides the shortcut row. |
| `menu_profile` | `true` | Profile chip at the top of the sheet. |
| `menu_native_toggle` | `true` | The "Show Home Assistant menus" switch. |

## Button

```yaml
type: custom:mobile-deck-button
entity: light.kitchen
name: Kitchen        # optional
icon: mdi:ceiling-light   # optional
show_state: true
show_slider: true    # swipe sideways to adjust
color: '#ffb300'     # optional active colour
icon_bg_inactive: default   # icon circle fill when off: default | none | state | primary | accent | red | blue | amber | ...
icon_bg_active: amber       # icon circle fill when on (same choices)
tap_action: { action: toggle }
hold_action: { action: more-info }
double_tap_action: { action: none }
```

Both icon-circle fills are drop-downs in the editor. `state` follows the entity's colour (light colour, domain colour), and the icon switches between dark and light automatically so it stays readable on any solid fill.

If you don't choose an icon, the button follows the entity's own icon (including state-based ones such as open/closed doors). In the editor the icon picker shows that icon as its placeholder.

Slider support: `light` (brightness), `cover` (position), `fan` (speed), `media_player` (volume), `number` / `input_number`.

## Thermostat

```yaml
type: custom:mobile-deck-thermostat
entity: climate.living_room
name: Living room            # optional
humidity_entity: sensor.living_room_humidity   # optional, if the climate entity has no humidity
modes: [heat, cool, heat_cool, auto]            # optional, default = all the thermostat supports
step: 0.5                    # optional, default = the thermostat's own step
```

- One full-width row: **12 columns × 1 row** in a sections dashboard. Left to right: name and humidity over the current temperature, then `-` set point `+`, then the mode and power buttons. The mode button cycles through the modes; on wide screens (about 480 px and up) it becomes a Heat / Cool / Auto button bar.
- Shows name, humidity, current temperature and the set temperature. The card tints while the thermostat is actively heating or cooling.
- `+` and `-` change the set point by one step. Quick taps are combined into one request, sent 0.7 seconds after the last tap.
- In Heat/Cool (range) mode, tap the low or high number to choose which end `+` and `-` change.
- The power button turns it off, and back on in the last mode it used.
- Hold the name or temperature to open the full Home Assistant controls.
- If a service call fails (for example the thermostat rejects a mode), a Home Assistant notification shows the error instead of failing silently.

## Popup

```yaml
type: custom:mobile-deck-popup
hash: '#kitchen'
name: Kitchen
icon: mdi:fridge
cards:
  - type: tile
    entity: light.kitchen
```

Open it with a dock item or button whose tap action is **Navigate** to `#kitchen`. The popup card must be in the same view as whatever opens it. The browser back button closes it. Child cards are edited as YAML inside the popup editor.

## Compatibility notes

- This is a frontend plugin (a Lovelace resource), not a Python integration, so it installs from HACS under **Dashboard**.
- Hiding the header and sidebar means styling Home Assistant's internal elements (`ha-drawer`, `wa-drawer`, `hui-root`, `.header`). The selectors follow what [kiosk-mode](https://github.com/NemesisRE/kiosk-mode) uses for current Home Assistant, but Home Assistant can rename them in any release. If a release breaks the hiding, the dock still works and `?mdeck=off` restores everything.
- Search and Assist in the Menu sheet send Home Assistant's own keyboard shortcuts (`e` and `a`).
- Panel names in the Menu sheet follow your language. Button labels in the sheet are English only for now.
- The dock's frosted-glass look uses `backdrop-filter`. WebViews without it show a flat translucent bar.

## License

MIT
