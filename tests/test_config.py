import pytest

from print3dash.config import normalise_printer


@pytest.mark.parametrize("value,moon,web", [
    ("192.168.1.50", "http://192.168.1.50:7125", "http://192.168.1.50"),
    ("192.168.1.50:7126", "http://192.168.1.50:7126", "http://192.168.1.50"),
    ("http://qidi.local", "http://qidi.local:7125", "http://qidi.local"),
    ("https://printer.example:7125/", "https://printer.example:7125", "https://printer.example"),
])
def test_normalise_printer(value, moon, web):
    assert normalise_printer(value) == (moon, web)


def test_empty_printer_is_an_error():
    with pytest.raises(ValueError):
        normalise_printer("  ")
