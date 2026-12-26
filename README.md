# Film Background Tool

Mat a photo onto a solid-color background, preview the result, and export a new PNG or JPEG. You can process one photo or a folder of photos with the same settings. The app runs locally in your browser through a small Python server.

## Preview

![Film Background Tool showing a photo on a white square background](docs/gui-sample.png)

The screenshot shows an earlier output field; the current batch controls use **Choose output folder**.

## Requirements

- Python 3
- [Pillow](https://pillow.readthedocs.io/en/stable/installation/basic-installation.html)

Install Pillow:

```bash
python3 -m pip install Pillow
```

## Run

From the project directory:

```bash
python3 app.py
```

The app opens at `http://127.0.0.1:8765`. If that port is busy, it tries the next available port through `8774`; the terminal prints the address it chose. Keep the terminal running while you use the app, and press `Ctrl+C` to stop it.

## Use

### One photo

1. Drop a photo into the **Photo** area or click to browse.
2. Choose the background color, aspect ratio, size, buffer, and export format. The preview updates as you change settings.
3. Click **Export copy** to download the processed image.

The aspect ratio can match the photo, be square, 6:7, 16:9, or use custom dimensions. For 6:7 and 16:9, orientation can follow the photo or be set to landscape or portrait. The size control sets the background's long edge; custom dimensions set its width and height directly. The buffer reserves a margin around the photo, with a minimum of 5% on each side.

### A folder of photos

1. Click **Choose a folder** and select the folder containing the photos.
2. Click **Choose output folder** and select where to save the processed copies. The browser will ask for write access to that folder.
3. Set the background and export options, then click **Export folder**.

The first selected photo appears in the preview. The same settings are applied to every selected image. Batch export reports any files it could not process. Exported filenames include the output dimensions, and duplicate names in the same batch receive a number suffix. Folder export requires a browser that supports the folder picker and local file writing.

If the browser says a folder "contains system files," create a dedicated subfolder inside it (for example, `Documents/FilmBackgroundExports`) and select that subfolder. Browsers can block access to broad folders such as Documents or Downloads for security reasons.

## Notes

- Exports are new files; the source photos are not modified.
- PNG and JPEG are available. JPEG export uses quality 95.
- The output image dimensions are capped at 20,000 pixels per side.
