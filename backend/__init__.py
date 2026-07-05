# Register the HEIC/HEIF decoder with Pillow once, for every entry point that
# imports the backend package (iPhone photos are .heic by default).
try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass
