from apps.users.api.business_card import BusinessCardSerializer


def _errors(design):
    serializer = BusinessCardSerializer(data={"design": design}, partial=True)
    serializer.is_valid()
    return serializer.errors.get("design")


def test_design_accepts_layers():
    assert _errors({"canvas": {}, "layers": [{"id": "a", "type": "text"}]}) is None


def test_design_can_be_cleared():
    assert _errors({}) is None


def test_design_needs_layers():
    assert _errors({"canvas": {}}) == ["Design needs a list of layers."]


def test_design_size_is_capped():
    big = {"layers": [{"content": "x" * 1_000_001}]}
    assert _errors(big) == ["Design is too large (max 1 MB)."]
